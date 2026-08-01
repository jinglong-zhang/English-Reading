import { Check, Cloud, DollarSign, Headphones, Languages, Save, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import type { Settings } from "../../shared/types";
import { api, formatMoney } from "../api";
import { Loading, Notice, PageTitle } from "../components";

export default function SettingsPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [usage, setUsage] = useState<{ spentMicroUsd: number; budgetMicroUsd: number } | null>(null);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    Promise.all([api<Settings>("/settings"), api<any>("/usage")])
      .then(([preferences, currentUsage]) => {
        setSettings(preferences);
        setUsage(currentUsage);
      })
      .catch((err) => setError(err.message));
  }, []);

  async function save() {
    if (!settings) return;
    setError("");
    try {
      const saved = await api<Settings>("/settings", {
        method: "PATCH",
        body: JSON.stringify(settings)
      });
      setSettings(saved);
      setMessage("设置已保存；口音只影响之后新生成的音频。");
      window.setTimeout(() => setMessage(""), 3000);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  if (!settings && !error) return <Loading />;

  return (
    <div className="page-stack settings-page">
      <PageTitle eyebrow="READING PREFERENCES" title="阅读设置" />
      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
      {settings && (
        <>
          <section className="settings-section">
            <div className="settings-heading">
              <Headphones size={20} />
              <div>
                <h3>声音与跟读</h3>
                <p>新文章按所选口音生成，已生成音频保持不变。</p>
              </div>
            </div>
            <div className="segmented">
              <button
                className={settings.accent === "en-US" ? "active" : ""}
                onClick={() => setSettings({ ...settings, accent: "en-US", voice: "nova" })}
              >
                <span>美式英语</span>
                <small>Nova · 自然女声</small>
              </button>
              <button
                className={settings.accent === "en-GB" ? "active" : ""}
                onClick={() => setSettings({ ...settings, accent: "en-GB", voice: "fable" })}
              >
                <span>英式英语</span>
                <small>Fable · 叙事声线</small>
              </button>
            </div>
            <label className="setting-row">
              <span>
                <strong>默认播放速度</strong>
                <small>阅读页仍可临时切换</small>
              </span>
              <select
                value={settings.playbackRate}
                onChange={(event) =>
                  setSettings({ ...settings, playbackRate: Number(event.target.value) as Settings["playbackRate"] })
                }
              >
                {[0.75, 1, 1.25, 1.5].map((rate) => (
                  <option key={rate} value={rate}>
                    {rate}×
                  </option>
                ))}
              </select>
            </label>
            <label className="setting-row">
              <span>
                <strong>句间停顿</strong>
                <small>给跟读留出呼吸时间</small>
              </span>
              <select
                value={settings.sentenceGapMs}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    sentenceGapMs: Number(event.target.value) as Settings["sentenceGapMs"]
                  })
                }
              >
                <option value={0}>无停顿</option>
                <option value={1000}>1 秒</option>
                <option value={2000}>2 秒</option>
              </select>
            </label>
          </section>

          <section className="settings-section">
            <div className="settings-heading">
              <Languages size={20} />
              <div>
                <h3>双语显示</h3>
                <p>控制文章首次打开时的默认状态。</p>
              </div>
            </div>
            <label className="toggle-row">
              <span>
                <strong>默认显示逐段翻译</strong>
                <small>阅读页可随时隐藏全文或单独展开</small>
              </span>
              <input
                type="checkbox"
                checked={settings.translationVisible}
                onChange={(event) => setSettings({ ...settings, translationVisible: event.target.checked })}
              />
            </label>
          </section>

          <section className="settings-section">
            <div className="settings-heading">
              <DollarSign size={20} />
              <div>
                <h3>AI 月度预算</h3>
                <p>达到工具预算后暂停新识别、翻译、音频和查词。</p>
              </div>
            </div>
            <div className="budget-card">
              <div>
                <span>本月已预留与使用</span>
                <strong>{formatMoney(usage?.spentMicroUsd || 0)}</strong>
              </div>
              <div>
                <span>当前上限</span>
                <strong>{formatMoney(settings.monthlyBudgetMicroUsd)}</strong>
              </div>
              <div className="budget-track">
                <span
                  style={{
                    width: `${Math.min(
                      100,
                      ((usage?.spentMicroUsd || 0) / settings.monthlyBudgetMicroUsd) * 100
                    )}%`
                  }}
                />
              </div>
            </div>
            <label className="setting-row">
              <span>
                <strong>上限（美元）</strong>
                <small>建议同时在阿里云费用中心设置余额与消费提醒</small>
              </span>
              <input
                className="budget-input"
                type="number"
                min="0.5"
                max="100"
                step="0.5"
                value={settings.monthlyBudgetMicroUsd / 1_000_000}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    monthlyBudgetMicroUsd: Math.round(Number(event.target.value) * 1_000_000)
                  })
                }
              />
            </label>
          </section>

          <section className="security-card">
            <ShieldCheck size={23} />
            <div>
              <strong>个人空间已受保护</strong>
              <p>Cloudflare Access 验证白名单邮箱；原文与音频通过私有接口读取。</p>
            </div>
            <Check size={20} />
          </section>

          <div className="technical-note">
            <Cloud size={17} />
            <span>第一版为在线模式。百炼密钥只存于服务端 Secret，不会发送到浏览器。</span>
          </div>

          <button className="button primary wide" onClick={save}>
            <Save size={18} /> 保存设置
          </button>
        </>
      )}
    </div>
  );
}
