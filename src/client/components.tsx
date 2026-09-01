import {
  AlertCircle,
  Check,
  ChevronRight,
  Clock3,
  FileText,
  LoaderCircle,
  RotateCcw,
  Trash2
} from "lucide-react";
import { useRef, useState } from "react";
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

const DELETE_ACTION_WIDTH = 88;

export function SwipeableArticleCard({
  article,
  onRetry,
  onDelete,
  deleting = false
}: {
  article: ArticleSummary;
  onRetry?: (id: string) => void;
  onDelete: (id: string, title: string) => boolean | Promise<boolean>;
  deleting?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [dragOffset, setDragOffset] = useState<number | null>(null);
  const gesture = useRef({
    active: false,
    horizontal: false,
    startX: 0,
    startY: 0,
    base: 0,
    offset: 0,
    moved: false
  });

  const offset = dragOffset ?? (open ? -DELETE_ACTION_WIDTH : 0);

  function finishGesture() {
    if (!gesture.current.active) return;
    const nextOffset = gesture.current.offset;
    setOpen(nextOffset < -DELETE_ACTION_WIDTH / 2);
    setDragOffset(null);
    gesture.current.active = false;
  }

  return (
    <div className={`swipe-card-shell${open ? " is-open" : ""}`}>
      <button
        type="button"
        className="swipe-delete-action"
        aria-label={`删除《${article.title}》`}
        disabled={deleting}
        onFocus={() => setOpen(true)}
        onClick={async () => {
          const deleted = await onDelete(article.id, article.title);
          if (!deleted) setOpen(false);
        }}
      >
        {deleting ? <LoaderCircle className="spin" size={20} /> : <Trash2 size={20} />}
        <span>{deleting ? "删除中" : "删除"}</span>
      </button>
      <div
        className={`swipe-card-foreground${dragOffset !== null ? " is-dragging" : ""}`}
        style={{ transform: `translateX(${offset}px)` }}
        onPointerDown={(event) => {
          if (event.pointerType === "mouse" && event.button !== 0) return;
          gesture.current = {
            active: true,
            horizontal: false,
            startX: event.clientX,
            startY: event.clientY,
            base: open ? -DELETE_ACTION_WIDTH : 0,
            offset: open ? -DELETE_ACTION_WIDTH : 0,
            moved: false
          };
        }}
        onPointerMove={(event) => {
          const current = gesture.current;
          if (!current.active) return;
          const deltaX = event.clientX - current.startX;
          const deltaY = event.clientY - current.startY;
          if (!current.horizontal) {
            if (Math.abs(deltaY) > Math.abs(deltaX)) return;
            if (Math.abs(deltaX) < 6) return;
            current.horizontal = true;
            event.currentTarget.setPointerCapture(event.pointerId);
          }
          current.moved = current.moved || Math.abs(deltaX) > 8;
          const next = Math.max(-DELETE_ACTION_WIDTH, Math.min(0, current.base + deltaX));
          current.offset = next;
          setDragOffset(next);
        }}
        onPointerUp={finishGesture}
        onPointerCancel={finishGesture}
        onClickCapture={(event) => {
          if (gesture.current.moved || open) {
            event.preventDefault();
            event.stopPropagation();
            setOpen(false);
            gesture.current.moved = false;
          }
        }}
      >
        <ArticleCard article={article} onRetry={onRetry} />
      </div>
    </div>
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
