import {
  ArrowRight,
  BookOpen,
  ExternalLink,
  LoaderCircle,
  RefreshCw,
  Search,
  UploadCloud
} from "lucide-react";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import type {
  DiscoveryItem,
  DiscoveryResponse,
  DiscoveryTopic
} from "../../shared/types";
import { api, formatDate } from "../api";
import { Loading, Notice, PageTitle } from "../components";

const topics: Array<{ value: "" | DiscoveryTopic; label: string }> = [
  { value: "", label: "全部" },
  { value: "world", label: "世界" },
  { value: "technology", label: "科技" },
  { value: "science", label: "科学" },
  { value: "health", label: "健康" },
  { value: "environment", label: "环境" },
  { value: "culture", label: "文化" },
  { value: "lifestyle", label: "生活" }
];

const topicLabels: Record<DiscoveryTopic, string> = {
  world: "世界",
  technology: "科技",
  science: "科学",
  health: "健康",
  environment: "环境",
  culture: "文化",
  lifestyle: "生活"
};

export default function DiscoverPage() {
  const navigate = useNavigate();
  const [draft, setDraft] = useState("");
  const [query, setQuery] = useState("");
  const [topic, setTopic] = useState<"" | DiscoveryTopic>("");
  const [items, setItems] = useState<DiscoveryItem[]>([]);
  const [cursor, setCursor] = useState<string | null>(null);
  const [normalizedQuery, setNormalizedQuery] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [busyId, setBusyId] = useState("");
  const [error, setError] = useState("");
  const [itemError, setItemError] = useState<{ id: string; message: string } | null>(null);

  const load = useCallback(async (append = false, nextCursor?: string | null) => {
    setLoading(true);
    setError("");
    try {
      const params = new URLSearchParams();
      if (query) params.set("q", query);
      if (topic) params.set("topic", topic);
      if (append && nextCursor) params.set("cursor", nextCursor);
      const result = await api<DiscoveryResponse>(`/discovery?${params}`);
      setItems((current) => append ? [...current, ...result.items] : result.items);
      setCursor(result.nextCursor);
      setNormalizedQuery(result.normalizedQuery);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setLoading(false);
    }
  }, [query, topic]);

  useEffect(() => {
    load();
  }, [load]);

  function search(event: FormEvent) {
    event.preventDefault();
    setItems([]);
    setQuery(draft.trim());
  }

  async function refresh() {
    setSyncing(true);
    setError("");
    try {
      await api("/discovery/sync", { method: "POST", body: "{}" });
      await load();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setSyncing(false);
    }
  }

  async function addToReading(item: DiscoveryItem) {
    if (item.importedArticleId) return navigate(`/read/${item.importedArticleId}`);
    setBusyId(item.id);
    setItemError(null);
    try {
      const result = await api<{ id: string }>(`/discovery/${item.id}/import`, {
        method: "POST",
        body: "{}"
      });
      navigate(`/review/${result.id}`);
    } catch (reason) {
      setItemError({
        id: item.id,
        message: reason instanceof Error ? reason.message : String(reason)
      });
    } finally {
      setBusyId("");
    }
  }

  return (
    <div className="page-stack discover-page">
      <PageTitle
        eyebrow="DISCOVER"
        title="寻找今天的外刊"
        action={
          <Link to="/import" className="text-link">
            <UploadCloud size={15} /> 导入文件
          </Link>
        }
      />

      <section className="discovery-search-panel">
        <form className="discovery-search" onSubmit={search}>
          <Search size={19} />
          <input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            placeholder="搜索人工智能、健康、气候或你关心的话题"
            aria-label="搜索外刊"
          />
          <button className="button primary" type="submit">搜索</button>
        </form>
        <div className="topic-chips" aria-label="文章主题">
          {topics.map((item) => (
            <button
              key={item.value || "all"}
              className={topic === item.value ? "active" : ""}
              onClick={() => {
                setItems([]);
                setTopic(item.value);
              }}
            >
              {item.label}
            </button>
          ))}
          <button className="sync-discovery" onClick={refresh} disabled={syncing}>
            <RefreshCw size={14} className={syncing ? "spin" : ""} />
            刷新来源
          </button>
        </div>
      </section>

      {normalizedQuery && (
        <div className="query-hint">已按英文关键词 “{normalizedQuery}” 查找</div>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      {loading && !items.length ? (
        <Loading label={query ? "正在查找合适的文章…" : "正在整理近期优质内容…"} />
      ) : items.length ? (
        <>
          <div className="discovery-grid">
            {items.map((item) => (
              <article className="discovery-card" key={item.id}>
                <div className="discovery-card-meta">
                  <strong>{item.sourceName}</strong>
                  <span>{formatDate(item.publishedAt)}</span>
                </div>
                <div className="discovery-topics">
                  {item.topics.slice(0, 3).map((value) => (
                    <span key={value}>{topicLabels[value]}</span>
                  ))}
                </div>
                <h2>{item.title}</h2>
                {item.author && <div className="discovery-author">By {item.author}</div>}
                <p>{item.summary || "打开原文了解文章内容。"}</p>
                {itemError?.id === item.id && (
                  <Notice tone="error">
                    {itemError.message}，你仍可直接打开原文。
                  </Notice>
                )}
                <footer>
                  <button
                    className="button primary"
                    onClick={() => addToReading(item)}
                    disabled={busyId === item.id}
                  >
                    {busyId === item.id ? (
                      <><LoaderCircle size={16} className="spin" /> 正在提取正文</>
                    ) : item.importedArticleId ? (
                      <><BookOpen size={16} /> 继续阅读</>
                    ) : (
                      <>加入阅读 <ArrowRight size={16} /></>
                    )}
                  </button>
                  <a href={item.sourceUrl} target="_blank" rel="noreferrer">
                    原文 <ExternalLink size={14} />
                  </a>
                </footer>
              </article>
            ))}
          </div>
          {cursor && (
            <button className="button discovery-more" onClick={() => load(true, cursor)} disabled={loading}>
              {loading && <LoaderCircle size={16} className="spin" />} 加载更多
            </button>
          )}
        </>
      ) : (
        <section className="discovery-empty">
          <Search size={30} />
          <h2>{query ? "没有找到匹配的近期文章" : "内容源还没有完成同步"}</h2>
          <p>{query ? "试试更简短的关键词或切换主题。" : "刷新一次来源，即可看到近期推荐。"}</p>
          {!query && <button className="button primary" onClick={refresh}>立即同步</button>}
        </section>
      )}
    </div>
  );
}
