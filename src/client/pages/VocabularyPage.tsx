import { BookMarked, Check, LoaderCircle, RotateCcw, Search, Trash2, Volume2 } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { DictionaryDefinitionGroup, PronunciationResult, Settings } from "../../shared/types";
import { api } from "../api";
import { EmptyState, Loading, Notice, PageTitle } from "../components";
import { speakEnglishWord } from "../speech";

type VocabItem = {
  id: string;
  articleId: string;
  articleTitle: string;
  surface: string;
  lemma: string;
  ipa: string;
  meaningZh: string;
  partOfSpeech: string | null;
  formLabel: string | null;
  definitionsZh: string[];
  definitionsEn: DictionaryDefinitionGroup[];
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
  const [accent, setAccent] = useState<"en-US" | "en-GB">("en-US");
  const [pronunciations, setPronunciations] = useState<Record<string, PronunciationResult>>({});
  const pronunciationAudioRef = useRef<HTMLAudioElement>(null);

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

  useEffect(() => {
    void api<Settings>("/settings").then((settings) => setAccent(settings.accent)).catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const words = [...new Set(items.map((item) => item.surface.toLowerCase()))];
    let cursor = 0;
    async function worker() {
      while (!cancelled && cursor < words.length) {
        const word = words[cursor++];
        try {
          const result = await api<PronunciationResult>(
            `/pronunciations/${encodeURIComponent(word)}?accent=${encodeURIComponent(accent)}`
          );
          if (!cancelled) setPronunciations((current) => ({ ...current, [word]: result }));
        } catch {
          // The vocabulary list remains usable when pronunciation metadata is temporarily unavailable.
        }
      }
    }
    void Promise.all([worker(), worker(), worker()]);
    return () => {
      cancelled = true;
    };
  }, [accent, items]);

  function pronounce(item: VocabItem) {
    const result = pronunciations[item.surface.toLowerCase()];
    const audio = pronunciationAudioRef.current;
    if (result?.status === "ready" && result.audioUrl && audio) {
      if (audio.src !== result.audioUrl) audio.src = result.audioUrl;
      audio.currentTime = 0;
      void audio.play().catch(() => setError("发音暂时无法播放，请稍后再试"));
      return;
    }
    if (accent === "en-GB") speakEnglishWord(item.surface, "en-GB");
    else setError("这个词暂时没有可靠的美式词典录音");
  }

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
                  <h3>{item.surface}</h3>
                  <span>{item.ipa}</span>
                  {(item.partOfSpeech || item.formLabel) && (
                    <div className="vocab-form">
                      {item.partOfSpeech}
                      {item.formLabel ? ` · ${item.formLabel}` : ""}
                    </div>
                  )}
                </div>
                <button
                  className="pronounce small"
                  onClick={() => pronounce(item)}
                  disabled={!pronunciations[item.surface.toLowerCase()]}
                  aria-label="播放发音"
                >
                  {pronunciations[item.surface.toLowerCase()] ? (
                    <Volume2 size={18} />
                  ) : (
                    <LoaderCircle className="spin" size={18} />
                  )}
                </button>
              </header>
              <ol className="vocab-meanings">
                {(item.definitionsZh.length ? item.definitionsZh : [item.meaningZh]).map((definition) => (
                  <li key={definition}>{definition}</li>
                ))}
              </ol>
              {item.definitionsEn.length > 0 && (
                <details className="vocab-english-definitions">
                  <summary>查看韦氏英文释义</summary>
                  {item.definitionsEn.map((entry) => (
                    <section key={`${entry.headword}:${entry.partOfSpeech}`}>
                      <strong>
                        {entry.headword} <em>{entry.partOfSpeech}</em>
                      </strong>
                      <ol>
                        {entry.senses.map((sense) => (
                          <li key={sense}>{sense}</li>
                        ))}
                      </ol>
                    </section>
                  ))}
                </details>
              )}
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
      {(Object.values(pronunciations).some((item) => item.source === "merriam-webster") ||
        items.some((item) => item.definitionsEn.length > 0)) && (
        <a
          className="pronunciation-credit vocabulary-credit"
          href="https://www.merriam-webster.com/"
          target="_blank"
          rel="noreferrer"
        >
          <img
            src="https://dictionaryapi.com/images/MWLogo.png"
            width="50"
            height="50"
            alt="Merriam-Webster"
          />
          <span>Definitions and pronunciation from Merriam-Webster’s Collegiate® Dictionary</span>
        </a>
      )}
      <audio ref={pronunciationAudioRef} preload="auto" />
    </div>
  );
}
