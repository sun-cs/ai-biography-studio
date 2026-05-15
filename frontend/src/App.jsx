import { useState } from "react";

const API_BASE = import.meta.env.VITE_API_BASE || "http://localhost:3002";
const TOKEN_KEY = "memoir_token";
const USER_KEY = "memoir_user";

export default function App() {
    const [token, setToken] = useState(localStorage.getItem(TOKEN_KEY) || "");
    const [user, setUser] = useState(() => {
        const raw = localStorage.getItem(USER_KEY);
        return raw ? JSON.parse(raw) : null;
    });

    const [authMode, setAuthMode] = useState("login");
    const [authName, setAuthName] = useState("");
    const [authEmail, setAuthEmail] = useState("");
    const [authPassword, setAuthPassword] = useState("");
    const [authLoading, setAuthLoading] = useState(false);
    const [authError, setAuthError] = useState("");

    const [speech, setSpeech] = useState("");
    const [timeline, setTimeline] = useState("");
    const [style, setStyle] = useState("温暖、真诚、富有细节");
    const [promptHint, setPromptHint] = useState("");
    const [files, setFiles] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState("");
    const [biography, setBiography] = useState("");

    const timelineCount = timeline.split("\n").map((item) => item.trim()).filter(Boolean).length;

    async function handleAuthSubmit(event) {
        event.preventDefault();
        setAuthError("");
        setAuthLoading(true);
        try {
            const endpoint = authMode === "login" ? "/api/auth/login" : "/api/auth/register";
            const body =
                authMode === "login"
                    ? { email: authEmail, password: authPassword }
                    : { name: authName || "回忆录用户", email: authEmail, password: authPassword };

            const response = await fetch(`${API_BASE}${endpoint}`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body)
            });

            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "认证失败");

            localStorage.setItem(TOKEN_KEY, data.token);
            localStorage.setItem(USER_KEY, JSON.stringify(data.user));
            setToken(data.token);
            setUser(data.user);
            setAuthPassword("");
        } catch (err) {
            setAuthError(err.message || "认证失败，请重试。");
        } finally {
            setAuthLoading(false);
        }
    }

    function logout() {
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
        setToken("");
        setUser(null);
        setBiography("");
        setError("");
    }

    async function handleSubmit(event) {
        event.preventDefault();
        setError("");
        setBiography("");

        const formData = new FormData();
        formData.append("speech", speech);
        formData.append("timeline", timeline);
        formData.append("style", style);
        formData.append("promptHint", promptHint);
        files.forEach((file) => formData.append("documents", file));

        try {
            setLoading(true);
            const response = await fetch(`${API_BASE}/api/generate-biography`, {
                method: "POST",
                headers: { Authorization: `Bearer ${token}` },
                body: formData
            });

            const data = await response.json();
            if (!response.ok) throw new Error(data.error || "请求失败");

            setBiography(data.biography || "");
        } catch (err) {
            setError(err.message || "生成失败，请重试。");
        } finally {
            setLoading(false);
        }
    }

    return (
        <main className="page">
            <div className="ambient ambient-a" />
            <div className="ambient ambient-b" />
            <section className="card">
                {!token || !user ? (
                    <div className="auth-shell">
                        <div>
                            <p className="badge">Secure Access</p>
                            <h1>回忆录</h1>
                            <p className="subtext">登录后开启你的专属传记创作空间。</p>
                        </div>

                        <form className="auth-form panel" onSubmit={handleAuthSubmit}>
                            <div className="auth-switch">
                                <button
                                    type="button"
                                    className={authMode === "login" ? "ghost-btn active" : "ghost-btn"}
                                    onClick={() => setAuthMode("login")}
                                >
                                    登录
                                </button>
                                <button
                                    type="button"
                                    className={authMode === "register" ? "ghost-btn active" : "ghost-btn"}
                                    onClick={() => setAuthMode("register")}
                                >
                                    注册
                                </button>
                            </div>

                            {authMode === "register" && (
                                <label>
                                    昵称
                                    <input type="text" value={authName} onChange={(e) => setAuthName(e.target.value)} placeholder="请输入昵称" />
                                </label>
                            )}

                            <label>
                                邮箱
                                <input type="email" required value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} placeholder="you@example.com" />
                            </label>

                            <label>
                                密码
                                <input type="password" required minLength={6} value={authPassword} onChange={(e) => setAuthPassword(e.target.value)} placeholder="至少6位" />
                            </label>

                            <button type="submit" disabled={authLoading}>
                                {authLoading ? "处理中..." : authMode === "login" ? "登录并进入" : "注册并进入"}
                            </button>
                            {authError && <p className="error">{authError}</p>}
                        </form>
                    </div>
                ) : (
                    <>
                        <header className="hero">
                            <div>
                                <p className="badge">AI Biography Studio</p>
                                <h1>回忆录</h1>
                                <p className="subtext">你好，{user.name}。根据你的口述、资料与时间线，生成一篇专属传记。</p>
                            </div>

                            <div className="stats">
                                <article><span>口述字数</span><strong>{speech.length}</strong></article>
                                <article><span>时间节点</span><strong>{timelineCount}</strong></article>
                                <article><span>上传文件</span><strong>{files.length}</strong></article>
                                <article><span>账号</span><strong className="email">{user.email}</strong></article>
                            </div>
                        </header>

                        <div className="layout">
                            <form onSubmit={handleSubmit} className="form panel">
                                <label>
                                    口述内容（必填）
                                    <textarea required rows={8} placeholder="例如：我出生在... 后来在... 经历了..." value={speech} onChange={(e) => setSpeech(e.target.value)} />
                                </label>

                                <label>
                                    时间线（每行一个事件）
                                    <textarea rows={5} placeholder={"例如：\n2008 - 毕业\n2012 - 创业\n2020 - 转型"} value={timeline} onChange={(e) => setTimeline(e.target.value)} />
                                </label>

                                <label>
                                    写作风格
                                    <input type="text" value={style} onChange={(e) => setStyle(e.target.value)} placeholder="如：克制、诗意、纪实" />
                                </label>

                                <label>
                                    补充提示词（用于重点补充）
                                    <textarea rows={3} placeholder="例如：突出我在创业低谷期如何重建信心；强调我与家人的关系变化" value={promptHint} onChange={(e) => setPromptHint(e.target.value)} />
                                </label>

                                <label>
                                    上传资料（txt/md，最多5个）
                                    <input type="file" accept=".txt,.md,text/plain,text/markdown" multiple onChange={(e) => setFiles(Array.from(e.target.files || []).slice(0, 5))} />
                                </label>

                                {!!files.length && (
                                    <div className="file-list">
                                        {files.map((file) => (
                                            <span key={file.name} className="file-chip">{file.name}</span>
                                        ))}
                                    </div>
                                )}

                                <button type="submit" disabled={loading}>
                                    {loading ? "正在编织你的传记..." : "生成我的传记"}
                                </button>
                                <button type="button" className="ghost-btn" onClick={logout}>退出登录</button>
                                {error && <p className="error">{error}</p>}
                            </form>

                            <aside className="panel result-pane">
                                <div className="result-title">
                                    <h2>生成结果</h2>
                                    <span>{biography ? "已生成" : "待生成"}</span>
                                </div>
                                {biography ? (
                                    <pre>{biography}</pre>
                                ) : (
                                    <p className="placeholder">输入内容后点击“生成我的传记”，这里将出现你的专属故事。</p>
                                )}
                            </aside>
                        </div>
                    </>
                )}
            </section>
        </main>
    );
}