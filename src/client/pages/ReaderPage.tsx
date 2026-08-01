import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Gauge,
  LoaderCircle,
  Pause,
  Play,
  Repeat2,
  RotateCcw,
  Volume2,
  X
} from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import type { ArticleDetail, LookupResult, Sentence, Settings } from "../../shared/types";
import { api } from "../api";
import { Loading, Notice, StatusPill } from "../components";

type SelectedWord = { surface: string; sentence: Sentence };

function tokenize(text: string) {
  return text.split(/([A-Za-z]+(?:['’-][A-Za-z]+)*)/g);
}

export default function ReaderPage() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const [article, setArticle] = useState<ArticleDetail | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [translationVisible, setTranslationVisible] = useState(true);
  const [openTranslations, setOpenTranslations] = useState<Set<string>>(new Set());
  const [currentIndex, setCurrentIndex] = useState(-1);
  const [playing, setPlaying] = useState(false);
  const [repeat, setRepeat] = useState(false);
  const [selected, setSelected] = useState<SelectedWord | null>(null);
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const audioRef = useRef<HTMLAudioElement>(null);
  const sentenceRefs = useRef(new Map<string, HTMLElement>());

  const sentences = useMemo(
    () => article?.paragraphs.flatMap((paragraph) => paragraph.sentences) || [],
    [article]
  );

  const load = useCallback(async () => {
    try {
      const [detail, preferences] = await Promise.all([
        api<ArticleDetail>(`/articles/${id}`),
        api<Settings>("/settings")
      ]);
      setArticle(detail);
      setSettings(preferences);
      setTranslationVisible(preferences.translationVisible);
      if (detail.status !== "ready") {
        window.setTimeout(load, 3500);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [id]);

  useEffect(() => {
    load();
  }, [load]);

  const saveProgress = useCallback(
    (secondsDelta: number) => {
      if (!sentences.length) return;
      const index = Math.max(0, currentIndex);
      void api(`/progress/${id}`, {
        method: "PUT",
        keepalive: true,
        body: JSON.stringify({
          sentenceId: sentences[index]?.id || null,
          progress: (index + 1) / sentences.length,
          secondsDelta
        })
      }).catch(() => undefined);
    },
    [currentIndex, id, sentences]
  );

  useEffect(() => {
    const timer = window.setInterval(() => saveProgress(30), 30_000);
    return () => window.clearInterval(timer);
  }, [saveProgress]);

  function playAt(index: number) {
    const sentence = sentences[index];
    if (!sentence?.audioReady || !audioRef.current) return;
    setCurrentIndex(index);
    setPlaying(true);
    audioRef.current.src = `/api/audio/${sentence.id}`;
    audioRef.current.playbackRate = settings?.playbackRate || 1;
    void audioRef.current.play().catch(() => {
      setPlaying(false);
      setError("iPhone 需要先点一次播放按钮才能开始音频");
    });
    window.setTimeout(
      () => sentenceRefs.current.get(sentence.id)?.scrollIntoView({ behavior: "smooth", block: "center" }),
      80
    );
  }

  function onEnded() {
    if (repeat) return playAt(currentIndex);
    const next = currentIndex + 1;
    if (next >= sentences.length) {
      setPlaying(false);
      return;
    }
    window.setTimeout(() => playAt(next), settings?.sentenceGapMs || 0);
  }

  async function selectWord(surface: string, sentence: Sentence) {
    setSelected({ surface, sentence });
    setLookup(null);
    setSaved(false);
    setLookupBusy(true);
    try {
      setLookup(
        await api<LookupResult>("/lookup", {
          method: "POST",
          body: JSON.stringify({ surface, sentence: sentence.sourceText })
        })
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLookupBusy(false);
    }
  }

  async function saveWord() {
    if (!lookup || !selected || !article) return;
    try {
      await api("/vocabulary", {
        method: "POST",
        body: JSON.stringify({
          articleId: article.id,
          sentenceId: selected.sentence.id,
          ...lookup
        })
      });
      setSaved(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function complete() {
    try {
      await api(`/checkins/${id}`, { method: "POST", body: "{}" });
      setArticle((current) => (current ? { ...current, completedAt: new Date().toISOString() } : current));
      saveProgress(0);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  if (!article && !error) return <Loading label="正在排版文章…" />;
  if (!article) return <Notice tone="error">{error}</Notice>;
  if (article.status !== "ready") {
    return (
      <div className="processing-screen">
        <button className="icon-button top-back" onClick={() => navigate("/library")}>
          <ArrowLeft />
        </button>
        <div className="processing-glyph">
          <span>Aa</span>
          <LoaderCircle className="spin" size={27} />
        </div>
        <div className="eyebrow">BACKGROUND PROCESSING</div>
        <h1>{article.status === "voicing" ? "正在生成逐句音频" : "正在准备双语文章"}</h1>
        <p>处理会在后台继续。完成后，文章会自动变为可阅读状态。</p>
        <StatusPill status={article.status} />
        {article.errorMessage && <Notice tone="error">{article.errorMessage}</Notice>}
      </div>
    );
  }

  return (
    <div className="reader-layout">
      <header className="reader-topbar sticky">
        <button className="icon-button" onClick={() => navigate("/library")} aria-label="返回文章库">
          <ArrowLeft size={21} />
        </button>
        <div className="reader-top-title">
          <span>{article.source || "外刊精读"}</span>
          <strong>{article.title}</strong>
        </div>
        <a className="icon-button" href={`/api/articles/${id}/source`} target="_blank" rel="noreferrer">
          <ExternalLink size={19} />
        </a>
      </header>
      {error && (
        <div className="reader-notice">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      <article className="reading-paper">
        <header className="article-header">
          <div className="eyebrow">{article.source || "TODAY'S READING"}</div>
          <h1>{article.title}</h1>
          <div className="article-byline">
            <span>{article.pageCount} 页</span>
            <i />
            <span>{sentences.length} 句</span>
            <i />
            <button onClick={() => setTranslationVisible((value) => !value)}>
              {translationVisible ? <EyeOff size={15} /> : <Eye size={15} />}
              {translationVisible ? "隐藏翻译" : "显示翻译"}
            </button>
          </div>
        </header>
        <div className="article-body">
          {article.paragraphs.map((paragraph) => {
            const showTranslation = translationVisible || openTranslations.has(paragraph.id);
            return (
              <section className="reading-paragraph" key={paragraph.id}>
                <div className="english-copy">
                  {paragraph.sentences.map((sentence) => {
                    const index = sentences.findIndex((item) => item.id === sentence.id);
                    return (
                      <span
                        key={sentence.id}
                        ref={(node) => {
                          if (node) sentenceRefs.current.set(sentence.id, node);
                        }}
                        className={`sentence ${index === currentIndex ? "speaking" : ""}`}
                        onDoubleClick={() => playAt(index)}
                      >
                        {tokenize(sentence.sourceText).map((token, tokenIndex) =>
                          /^[A-Za-z]/.test(token) ? (
                            <button
                              className="word"
                              key={`${token}-${tokenIndex}`}
                              onClick={() => selectWord(token, sentence)}
                            >
                              {token}
                            </button>
                          ) : (
                            <span key={`${token}-${tokenIndex}`}>{token}</span>
                          )
                        )}{" "}
                      </span>
                    );
                  })}
                </div>
                {showTranslation ? (
                  <div className="translation-copy">
                    <span>译</span>
                    <p>{paragraph.translationZh}</p>
                  </div>
                ) : (
                  <button
                    className="show-translation"
                    onClick={() => setOpenTranslations((current) => new Set(current).add(paragraph.id))}
                  >
                    <ChevronDown size={15} /> 展开本段翻译
                  </button>
                )}
              </section>
            );
          })}
        </div>
        <footer className="article-complete">
          <div className="ornament">§</div>
          <h2>{article.completedAt ? "今天的阅读已经完成" : "读到这里，完成今天的外刊。"}</h2>
          <p>你可以继续听一遍全文，或把今天的进度记入打卡日历。</p>
          <button className="button primary" onClick={complete} disabled={Boolean(article.completedAt)}>
            <Check size={18} /> {article.completedAt ? "已完成打卡" : "完成今日阅读"}
          </button>
        </footer>
      </article>

      <div className="audio-dock">
        <audio
          ref={audioRef}
          onEnded={onEnded}
          onPause={() => setPlaying(false)}
          onPlay={() => setPlaying(true)}
        />
        <button
          className="dock-play"
          onClick={() => {
            if (playing) audioRef.current?.pause();
            else playAt(currentIndex >= 0 ? currentIndex : 0);
          }}
          aria-label={playing ? "暂停" : "播放"}
        >
          {playing ? <Pause fill="currentColor" /> : <Play fill="currentColor" />}
        </button>
        <div className="dock-copy">
          <strong>{currentIndex >= 0 ? `第 ${currentIndex + 1} 句` : "全文跟读"}</strong>
          <span>
            {currentIndex >= 0
              ? sentences[currentIndex]?.sourceText.slice(0, 55)
              : "点按播放，逐句高亮并自动滚动"}
          </span>
        </div>
        <button className={repeat ? "active" : ""} onClick={() => setRepeat((value) => !value)}>
          <Repeat2 size={19} />
        </button>
        <button
          onClick={() => {
            if (!settings) return;
            const rates = [0.75, 1, 1.25, 1.5] as const;
            const next = rates[(rates.indexOf(settings.playbackRate) + 1) % rates.length];
            setSettings({ ...settings, playbackRate: next });
            if (audioRef.current) audioRef.current.playbackRate = next;
          }}
        >
          <Gauge size={18} />
          <small>{settings?.playbackRate || 1}×</small>
        </button>
      </div>

      {selected && (
        <div className="sheet-backdrop" onClick={() => setSelected(null)}>
          <aside className="lookup-sheet" onClick={(event) => event.stopPropagation()}>
            <div className="sheet-handle" />
            <button className="sheet-close" onClick={() => setSelected(null)}>
              <X size={20} />
            </button>
            {lookupBusy ? (
              <Loading label="正在结合原句查询…" />
            ) : lookup ? (
              <>
                <div className="lookup-word">
                  <div>
                    <div className="eyebrow">WORD IN CONTEXT</div>
                    <h2>{lookup.lemma}</h2>
                    <span>{lookup.ipa}</span>
                  </div>
                  <button
                    className="pronounce"
                    onClick={() => {
                      const audio = new Audio(lookup.audioUrl);
                      void audio.play();
                    }}
                  >
                    <Volume2 size={21} />
                  </button>
                </div>
                <div className="lookup-meaning">
                  <span>本句释义</span>
                  <strong>{lookup.meaningZh}</strong>
                </div>
                <blockquote>{lookup.sentence}</blockquote>
                <button className="button primary wide" onClick={saveWord} disabled={saved}>
                  {saved ? <Check size={18} /> : <BookmarkPlus size={18} />}
                  {saved ? "已加入生词本" : "加入生词本"}
                </button>
              </>
            ) : (
              <Notice tone="error">查询失败，请稍后再试。</Notice>
            )}
          </aside>
        </div>
      )}
    </div>
  );
}
