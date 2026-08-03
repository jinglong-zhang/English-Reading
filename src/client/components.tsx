import {
  AlertCircle,
  Check,
  ChevronRight,
  Clock3,
  FileText,
  LoaderCircle,
  RotateCcw
} from "lucide-react";
import { Link } from "react-router-dom";
import type { ArticleStatus, ArticleSummary } from "../shared/types";
import { formatDate } from "./api";

const statusLabels: Record<ArticleStatus, string> = {
  uploading: "正在上传",
  extracting: "正在识别",
  needs_review: "等待校对",
  queued: "排队中",
  translating: "正在翻译",
  voicing: "可阅读 · 配音中",
  ready: "可以阅读",
  failed: "处理失败"
};

export function PageTitle({
  eyebrow,
  title,
  action
}: {
  eyebrow?: string;
  title: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="page-title-row">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h2 className="page-title">{title}</h2>
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  title,
  body,
  action
}: {
  title: string;
  body: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty-state">
      <div className="empty-mark">Aa</div>
      <h3>{title}</h3>
      <p>{body}</p>
      {action}
    </div>
  );
}

export function Loading({ label = "正在读取…" }: { label?: string }) {
  return (
    <div className="loading">
      <LoaderCircle className="spin" size={22} />
      <span>{label}</span>
    </div>
  );
}

export function Notice({
  children,
  tone = "neutral"
}: {
  children: React.ReactNode;
  tone?: "neutral" | "error" | "success";
}) {
  return (
    <div className={`notice ${tone}`}>
      {tone === "error" ? <AlertCircle size={18} /> : tone === "success" ? <Check size={18} /> : null}
      <span>{children}</span>
    </div>
  );
}

export function StatusPill({ status }: { status: ArticleStatus }) {
  const working = ["uploading", "extracting", "queued", "translating", "voicing"].includes(status);
  return (
    <span className={`status-pill status-${status}`}>
      {working && <LoaderCircle size={12} className="spin" />}
      {status === "failed" && <AlertCircle size={12} />}
      {statusLabels[status]}
    </span>
  );
}

export function ArticleCard({
  article,
  onRetry
}: {
  article: ArticleSummary;
  onRetry?: (id: string) => void;
}) {
  const href = article.status === "needs_review" ? `/review/${article.id}` : `/read/${article.id}`;
  return (
    <article className="article-card">
      <Link to={href} className="article-card-main">
        <div className="article-icon">
          <FileText size={21} />
        </div>
        <div className="article-copy">
          <div className="article-meta">
            <span>{article.source || "外刊文章"}</span>
            <span>·</span>
            <span>{formatDate(article.publishedAt || article.createdAt)}</span>
          </div>
          <h3>{article.title}</h3>
          {article.titleZh && <p className="article-card-title-translation">{article.titleZh}</p>}
          <div className="article-footer">
            <StatusPill status={article.status} />
            {(article.status === "ready" || article.status === "voicing") && (
              <span className="progress-label">{Math.round(article.progress * 100)}%</span>
            )}
          </div>
        </div>
        <ChevronRight size={20} className="muted" />
      </Link>
      {(article.status === "ready" || article.status === "voicing") && (
        <div className="progress-track">
          <span style={{ width: `${article.progress * 100}%` }} />
        </div>
      )}
      {article.status === "failed" && onRetry && (
        <button className="retry-row" onClick={() => onRetry(article.id)}>
          <RotateCcw size={15} /> 重试失败步骤
        </button>
      )}
    </article>
  );
}

export function Stat({
  value,
  label,
  icon = "clock"
}: {
  value: string | number;
  label: string;
  icon?: "clock" | "check";
}) {
  return (
    <div className="stat">
      {icon === "clock" ? <Clock3 size={18} /> : <Check size={18} />}
      <div>
        <strong>{value}</strong>
        <span>{label}</span>
      </div>
    </div>
  );
}
