import { BookMarked, Check, RotateCcw, Search, Trash2, Volume2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { api } from "../api";
import { EmptyState, Loading, Notice, PageTitle } from "../components";

type VocabItem = {
  id: string;
  articleId: string;
  articleTitle: string;
  surface: string;
  lemma: string;
  ipa: string;
  meaningZh: string;
  sentence: string;
  mastered: boolean;
  createdAt: string;
};

export default function VocabularyPage() {
  const [items, setItems] = useState<VocabItem[]>([]);
  const [query, setQuery] = useState("");
  const [mastered, setMastered] = useState<"0" | "1" | "">("0");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setItems(
        await api<VocabItem[]>(
          `/vocabulary?q=${encodeURIComponent(query)}${mastered ? `&mastered=${mastered}` : ""}`
        )
      );
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [mastered, query]);

  useEffect(() => {
    const timer = window.setTimeout(load, 200);
    return () => window.clearTimeout(timer);
  }, [load]);

  async function toggle(item: VocabItem) {
    await api(`/vocabulary/${item.id}`, {
      method: "PATCH",
      body: JSON.stringify({ mastered: !item.mastered })
    });
    await load();
  }

  async function remove(id: string) {
    await api(`/vocabulary/${id}`, { method: "DELETE" });
    await load();
  }

  return (
    <div className="page-stack">
      <PageTitle eyebrow="WORDS YOU KEPT" title="生词本" />
      <div className="vocab-tabs">
        <button className={mastered === "0" ? "active" : ""} onClick={() => setMastered("0")}>
          学习中
        </button>
        <button className={mastered === "1" ? "active" : ""} onClick={() => setMastered("1")}>
          已掌握
        </button>
        <button className={mastered === "" ? "active" : ""} onClick={() => setMastered("")}>
          全部
        </button>
      </div>
      <label className="search-box">
        <Search size={18} />
        <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索单词或释义" />
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      {loading ? (
        <Loading />
      ) : items.length ? (
        <div className="vocab-list">
          {items.map((item) => (
            <article className={`vocab-card ${item.mastered ? "mastered" : ""}`} key={item.id}>
              <header>
                <div>
                  <h3>{item.lemma}</h3>
                  <span>{item.ipa}</span>
                </div>
                <button
                  className="pronounce small"
                  onClick={() => {
                    const utterance = new SpeechSynthesisUtterance(item.lemma);
                    utterance.lang = "en-US";
                    speechSynthesis.speak(utterance);
                  }}
                  aria-label="播放发音"
                >
                  <Volume2 size={18} />
                </button>
              </header>
              <strong className="vocab-meaning">{item.meaningZh}</strong>
              <p>{item.sentence}</p>
              <div className="vocab-source">《{item.articleTitle}》</div>
              <footer>
                <button onClick={() => toggle(item)}>
                  {item.mastered ? <RotateCcw size={15} /> : <Check size={15} />}
                  {item.mastered ? "重新学习" : "标记已掌握"}
                </button>
                <button onClick={() => remove(item.id)} className="danger-subtle">
                  <Trash2 size={15} /> 删除
                </button>
              </footer>
            </article>
          ))}
        </div>
      ) : (
        <EmptyState
          title={mastered === "1" ? "还没有已掌握的单词" : "暂时没有生词"}
          body="阅读文章时点按英文单词，就能查看释义并收藏到这里。"
          action={<BookMarked size={22} />}
        />
      )}
    </div>
  );
}
