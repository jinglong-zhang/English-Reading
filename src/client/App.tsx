import {
  BookMarked,
  BookOpenText,
  Compass,
  House,
  LoaderCircle,
  LockKeyhole,
  Settings as SettingsIcon
} from "lucide-react";
import { FormEvent, useEffect, useState } from "react";
import { NavLink, Route, Routes, useLocation } from "react-router-dom";
import HomePage from "./pages/HomePage";
import DiscoverPage from "./pages/DiscoverPage";
import ImportPage from "./pages/ImportPage";
import LibraryPage from "./pages/LibraryPage";
import ReaderPage from "./pages/ReaderPage";
import ReviewPage from "./pages/ReviewPage";
import SettingsPage from "./pages/SettingsPage";
import VocabularyPage from "./pages/VocabularyPage";

const navItems = [
  { to: "/", label: "今日", icon: House },
  { to: "/library", label: "文章", icon: BookOpenText },
  { to: "/discover", label: "发现", icon: Compass, primary: true },
  { to: "/vocabulary", label: "生词", icon: BookMarked },
  { to: "/settings", label: "设置", icon: SettingsIcon }
];

function AppShell() {
  const location = useLocation();
  const immersive = /^\/(read|review)\//.test(location.pathname);
  return (
    <div className={immersive ? "app immersive" : "app"}>
      {!immersive && (
        <header className="masthead">
          <div className="brand-kicker">THE DAILY MARGIN</div>
          <div className="brand-row">
            <h1>每日外刊</h1>
            <span className="edition">PERSONAL EDITION</span>
          </div>
        </header>
      )}
      <main className={immersive ? "main immersive-main" : "main"}>
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/discover" element={<DiscoverPage />} />
          <Route path="/import" element={<ImportPage />} />
          <Route path="/review/:id" element={<ReviewPage />} />
          <Route path="/read/:id" element={<ReaderPage />} />
          <Route path="/vocabulary" element={<VocabularyPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Routes>
      </main>
      {!immersive && (
        <nav className="bottom-nav" aria-label="主导航">
          {navItems.map(({ to, label, icon: Icon, primary }) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) =>
                `nav-item ${isActive ? "active" : ""} ${primary ? "nav-primary" : ""}`
              }
            >
              <Icon size={primary ? 24 : 21} strokeWidth={1.8} aria-hidden="true" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>
      )}
    </div>
  );
}

export default function App() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    fetch("/api/session", { credentials: "include" })
      .then((response) => setAuthenticated(response.ok))
      .catch(() => setAuthenticated(false));
  }, []);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/session", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password })
      });
      if (!response.ok) {
        const payload = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(payload.error || "登录失败");
      }
      setAuthenticated(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setBusy(false);
    }
  }

  if (authenticated === null) {
    return <div className="login-loading"><LoaderCircle className="spin" /></div>;
  }
  if (!authenticated) {
    return (
      <div className="login-page">
        <div className="login-card">
          <div className="brand-kicker">THE DAILY MARGIN</div>
          <h1>每日外刊</h1>
          <LockKeyhole size={25} strokeWidth={1.5} />
          <p>输入一次个人密码，这台设备以后会自动登录。</p>
          <form onSubmit={submit}>
            <input
              type="password"
              value={password}
              onChange={(event) => setPassword(event.target.value)}
              placeholder="个人密码"
              autoComplete="current-password"
              autoFocus
              required
            />
            {error && <span className="login-error">{error}</span>}
            <button className="button primary wide" disabled={busy}>
              {busy && <LoaderCircle className="spin" size={17} />}
              登录并记住我
            </button>
          </form>
        </div>
      </div>
    );
  }
  return <AppShell />;
}
