import { Search } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import type { ArticleSummary } from "../../shared/types";
import { api } from "../api";
import { EmptyState, Loading, Notice, PageTitle, SwipeableArticleCard } from "../components";

export default function LibraryPage() {
  const [articles, setArticles] = useState<ArticleSummary[]>([]);
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setArticles(
        await api<ArticleSummary[]>(
          `/articles?q=${encodeURIComponent(query)}&status=${encodeURIComponent(status)}`
        )
      );
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [query, status]);

  useEffect(() => {
    const timer = window.setTimeout(load, 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function retry(id: string) {
    try {
      await api(`/articles/${id}/retry`, { method: "POST", body: "{}" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function remove(id: string, title: string) {
    if (!window.confirm(`确定要从书架删除《${title}》吗？\n\n文章、阅读进度和相关音频都会被删除。`)) {
      return false;
    }
    setDeletingId(id);
    setMessage("");
    try {
      await api(`/articles/${id}`, { method: "DELETE" });
      setArticles((current) => current.filter((article) => article.id !== id));
      setError("");
      setMessage("文章已从书架删除");
      return true;
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="page-stack">
      <PageTitle eyebrow="YOUR ARCHIVE" title="文章书架" />
      <div className="filter-bar">
        <label className="search-box">
          <Search size={18} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="搜索标题或来源"
          />
        </label>
        <select value={status} onChange={(event) => setStatus(event.target.value)}>
          <option value="">全部状态</option>
          <option value="ready">可以阅读</option>
          <option value="needs_review">等待校对</option>
          <option value="extracting">正在识别</option>
          <option value="voicing">正在配音</option>
          <option value="failed">处理失败</option>
        </select>
      </div>
      {error && <Notice tone="error">{error}</Notice>}
      {message && <Notice tone="success">{message}</Notice>}
      {loading ? (
        <Loading />
      ) : articles.length ? (
        <div className="article-list">
          {articles.map((article) => (
            <SwipeableArticleCard
              key={article.id}
              article={article}
              onRetry={retry}
              onDelete={remove}
              deleting={deletingId === article.id}
            />
          ))}
        </div>
      ) : (
        <EmptyState title="没有找到文章" body="换个关键词或状态试试。" />
      )}
      {!loading && articles.length > 0 && (
        <p className="swipe-delete-hint">向左滑动文章卡片可以删除</p>
      )}
    </div>
  );
}
