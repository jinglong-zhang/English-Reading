import { ArrowLeft, LoaderCircle } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { ArticleDetail } from "../../shared/types";
import { api } from "../api";
import { Loading, Notice } from "../components";

const labels: Record<string, { eyebrow: string; title: string; detail: string }> = {
  uploading: {
    eyebrow: "UPLOADING",
    title: "正在保存文章",
    detail: "文件上传完成后会自动开始识别。"
  },
  extracting: {
    eyebrow: "TEXT RECOGNITION",
    title: "正在识别英文原文",
    detail: "系统正在整理标题、版面和正文段落。"
  },
  needs_review: {
    eyebrow: "CONTINUING AUTOMATICALLY",
    title: "正在继续处理",
    detail: "旧流程的校对步骤将自动跳过。"
  },
  queued: {
    eyebrow: "TRANSLATION QUEUED",
    title: "正在准备双语文章",
    detail: "识别已完成，即将开始翻译。"
  },
  translating: {
    eyebrow: "TRANSLATING",
    title: "正在生成中文翻译",
    detail: "长文章会分批翻译，缺失段落会自动补齐。"
  },
  voicing: {
    eyebrow: "READY TO READ",
    title: "双语文章已经完成",
    detail: "正在打开阅读页面，逐句音频会在后台继续生成。"
  }
};

export default function ReviewPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const detail = await api<ArticleDetail>(`/articles/${id}`);
      setArticle(detail);
      setError("");
      if (detail.status === "voicing" || detail.status === "ready") {
        navigate(`/read/${id}`, { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [id, navigate]);

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 3000);
    return () => window.clearInterval(timer);
  }, [load]);

  if (!article && !error) return <Loading label="正在读取处理进度…" />;
  if (!article) return <Notice tone="error">{error}</Notice>;

  const content = labels[article.status] || labels.translating;
  return (
    <div className="processing-screen">
      <button className="icon-button top-back" onClick={() => navigate("/library")} aria-label="返回">
        <ArrowLeft />
      </button>
      <div className="processing-glyph">
        <span>Aa</span>
        <LoaderCircle className="spin" size={27} />
      </div>
      <div className="eyebrow">{content.eyebrow}</div>
      <h1>{content.title}</h1>
      <p>{content.detail} 你可以关闭页面，后台会继续处理。</p>
      {article.status === "failed" && (
        <Notice tone="error">{article.errorMessage || "处理失败，系统已记录错误"}</Notice>
      )}
      {error && <Notice tone="error">{error}</Notice>}
    </div>
  );
}
