import {
  ArrowLeft,
  BookmarkPlus,
  Check,
  ChevronDown,
  ExternalLink,
  Eye,
  EyeOff,
  Gauge,
  HeadphoneOff,
  Headphones,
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
  const [loadingIndex, setLoadingIndex] = useState<number | null>(null);
  const [repeat, setRepeat] = useState(false);
  const [narrationControlsVisible, setNarrationControlsVisible] = useState(() => {
    try {
      return window.localStorage.getItem("daily-margin-narration-controls") !== "hidden";
    } catch {
      return true;
    }
  });
  const [selected, setSelected] = useState<SelectedWord | null>(null);
  const [lookup, setLookup] = useState<LookupResult | null>(null);
  const [lookupBusy, setLookupBusy] = useState(false);
  const [pronunciationBusy, setPronunciationBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");
  const audioRef = useRef<HTMLAudioElement>(null);
  const pronunciationAudioRef = useRef<HTMLAudioElement | null>(null);
  const pronunciationRequestRef = useRef(0);
  const playRequestRef = useRef(0);
  const playModeRef = useRef<"continuous" | "single">("continuous");
  const singleSentenceRef = useRef<number | null>(null);
  const sentenceRefs = useRef(new Map<string, HTMLElement>());

  const sentences = useMemo(
    () => article?.paragraphs.flatMap((paragraph) => paragraph.sentences) || [],
    [article]
  );

  const stopPronunciation = useCallback(() => {
    pronunciationRequestRef.current += 1;
    const audio = pronunciationAudioRef.current;
    pronunciationAudioRef.current = null;
    if (audio) {
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    window.speechSynthesis.cancel();
    setPronunciationBusy(false);
  }, []);

  useEffect(() => stopPronunciation, [stopPronunciation]);

  useEffect(() => {
    if (!selected || !lookup || lookup.audioUrl || settings?.accent !== "en-US") return;
    let cancelled = false;
    const refreshAudio = () => {
      void api<LookupResult>("/lookup", {
        method: "POST",
        body: JSON.stringify({ surface: selected.surface, sentence: selected.sentence.sourceText })
      })
        .then((refreshed) => {
          if (!cancelled && refreshed.audioUrl) {
            setLookup((current) => (current ? { ...current, audioUrl: refreshed.audioUrl } : current));
          }
        })
        .catch(() => undefined);
    };
    const timers = [4000, 15000].map((delay) => window.setTimeout(refreshAudio, delay));
    return () => {
      cancelled = true;
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [lookup?.audioUrl, selected, settings?.accent]);

  const loadArticle = useCallback(async () => {
    try {
      const detail = await api<ArticleDetail>(`/articles/${id}`);
      setArticle(detail);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [id]);

  useEffect(() => {
    void loadArticle();
    void api<Settings>("/settings")
      .then((preferences) => {
        setSettings(preferences);
        setTranslationVisible(preferences.translationVisible);
      })
      .catch((err) => setError(err instanceof Error ? err.message : String(err)));
  }, [loadArticle]);

  useEffect(() => {
    if (!article || article.status === "ready" || article.status === "failed") return;
    const timer = window.setInterval(() => void loadArticle(), 3000);
    return () => window.clearInterval(timer);
  }, [article, loadArticle]);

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

  function playAt(index: number, mode: "continuous" | "single" = "single") {
    const sentence = sentences[index];
    if (
      !article?.audioTrackReady ||
      sentence?.audioStartMs == null ||
      sentence.audioEndMs == null ||
      !audioRef.current
    ) return;
    const requestId = ++playRequestRef.current;
    const audio = audioRef.current;
    setError("");
    setLoadingIndex(index);
    setCurrentIndex(index);
    playModeRef.current = mode;
    singleSentenceRef.current = mode === "single" ? index : null;
    audio.playbackRate = settings?.playbackRate || 1;
    const seek = () => {
      if (playRequestRef.current === requestId) audio.currentTime = sentence.audioStartMs! / 1000;
    };
    if (audio.readyState >= 1) seek();
    else audio.addEventListener("loadedmetadata", seek, { once: true });
    void audio.play().then(() => {
      if (playRequestRef.current !== requestId) return;
      setLoadingIndex(null);
    }).catch((playError: DOMException) => {
      if (playRequestRef.current !== requestId || playError.name === "AbortError") return;
      setLoadingIndex(null);
      setPlaying(false);
      setError("音频暂时没有开始播放，请再点一次这句话的播放按钮");
    });
    window.setTimeout(
      () => sentenceRefs.current.get(sentence.id)?.scrollIntoView({ behavior: "smooth", block: "center" }),
      80
    );
  }

  function onTimeUpdate() {
    const audio = audioRef.current;
    if (!audio) return;
    const timeMs = audio.currentTime * 1000;
    const singleIndex = singleSentenceRef.current;
    if (playModeRef.current === "single" && singleIndex != null) {
      const sentence = sentences[singleIndex];
      if (sentence?.audioEndMs != null && timeMs >= sentence.audioEndMs - 30) {
        if (repeat && sentence.audioStartMs != null) {
          audio.currentTime = sentence.audioStartMs / 1000;
          void audio.play();
        } else {
          audio.pause();
          setPlaying(false);
        }
      }
      return;
    }
    const index = sentences.findIndex(
      (sentence) =>
        sentence.audioStartMs != null &&
        sentence.audioEndMs != null &&
        timeMs >= sentence.audioStartMs &&
        timeMs < sentence.audioEndMs
    );
    if (index >= 0 && index !== currentIndex) {
      setCurrentIndex(index);
      const sentence = sentences[index];
      window.setTimeout(
        () => sentenceRefs.current.get(sentence.id)?.scrollIntoView({ behavior: "smooth", block: "center" }),
        80
      );
    }
  }

  async function selectWord(surface: string, sentence: Sentence) {
    stopPronunciation();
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

  function pronounceLookup() {
    if (!lookup) return;
    stopPronunciation();
    setPronunciationBusy(true);
    const requestId = pronunciationRequestRef.current;
    let fallbackStarted = false;
    const speakWithDeviceVoice = () => {
      if (fallbackStarted || requestId !== pronunciationRequestRef.current) return;
      fallbackStarted = true;
      const audio = pronunciationAudioRef.current;
      pronunciationAudioRef.current = null;
      if (audio) audio.pause();
      window.speechSynthesis.cancel();
      setPronunciationBusy(false);
      const utterance = new SpeechSynthesisUtterance(lookup.lemma);
      utterance.lang = settings?.accent || "en-US";
      utterance.rate = 0.9;
      window.setTimeout(() => {
        if (requestId === pronunciationRequestRef.current) {
          window.speechSynthesis.speak(utterance);
        }
      }, 40);
    };
    if (lookup.audioUrl) {
      const audio = new Audio(lookup.audioUrl);
      pronunciationAudioRef.current = audio;
      audio.preload = "auto";
      audio.playbackRate = 1;
      audio.addEventListener("playing", () => setPronunciationBusy(false), { once: true });
      audio.addEventListener("error", speakWithDeviceVoice, { once: true });
      audio.addEventListener(
        "ended",
        () => {
          if (pronunciationAudioRef.current === audio) pronunciationAudioRef.current = null;
          setPronunciationBusy(false);
        },
        { once: true }
      );
      void audio.play().catch(speakWithDeviceVoice);
      return;
    }
    speakWithDeviceVoice();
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

  function toggleNarrationControls() {
    const next = !narrationControlsVisible;
    if (!next) {
      audioRef.current?.pause();
      setLoadingIndex(null);
    }
    setNarrationControlsVisible(next);
    try {
      window.localStorage.setItem("daily-margin-narration-controls", next ? "visible" : "hidden");
    } catch {
      // The control still works when private browsing blocks device storage.
    }
  }

  if (!article && !error) return <Loading label="正在排版文章…" />;
  if (!article) return <Notice tone="error">{error}</Notice>;
  const readable = article.status === "voicing" || article.status === "ready";
  const audioReadyCount = sentences.filter((sentence) => sentence.audioReady).length;
  const hasPlayableAudio = article.audioTrackReady;

  if (!readable) {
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
        <h1>正在准备双语文章</h1>
        <p>正文和翻译完成后会自动打开阅读页面，配音不再阻塞阅读。</p>
        <StatusPill status={article.status} />
        {article.errorMessage && <Notice tone="error">{article.errorMessage}</Notice>}
      </div>
    );
  }

  return (
    <div className={`reader-layout ${narrationControlsVisible ? "" : "narration-hidden"}`}>
      <header className="reader-topbar sticky">
        <button className="icon-button" onClick={() => navigate("/library")} aria-label="返回文章库">
          <ArrowLeft size={21} />
        </button>
        <div className="reader-top-title">
          <span>{article.source || "外刊精读"}</span>
          <strong>{article.title}</strong>
        </div>
        <div className="reader-actions">
          <button
            className={`icon-button ${narrationControlsVisible ? "active" : ""}`}
            onClick={toggleNarrationControls}
            aria-label={narrationControlsVisible ? "隐藏全文播放器" : "显示全文播放器"}
            aria-pressed={narrationControlsVisible}
            title={narrationControlsVisible ? "隐藏全文播放器" : "显示全文播放器"}
          >
            {narrationControlsVisible ? <HeadphoneOff size={19} /> : <Headphones size={19} />}
          </button>
          <a
            className="icon-button"
            href={`/api/articles/${id}/source`}
            target="_blank"
            rel="noreferrer"
            aria-label="打开原文"
          >
            <ExternalLink size={19} />
          </a>
        </div>
      </header>
      {error && (
        <div className="reader-notice">
          <Notice tone="error">{error}</Notice>
        </div>
      )}
      {article.status === "voicing" && (
        <div className="audio-generation-banner">
          <LoaderCircle className="spin" size={18} />
          <div>
            <strong>文章已可阅读，男声音频正在后台生成</strong>
            <span>
              已完成 {audioReadyCount}/{sentences.length} 句，无需停留在本页等待
            </span>
          </div>
        </div>
      )}
      <article className="reading-paper">
        <header className="article-header">
          <div className="eyebrow">{article.source || "TODAY'S READING"}</div>
          <h1>{article.title}</h1>
          {translationVisible && article.titleZh && (
            <p className="article-title-translation">{article.titleZh}</p>
          )}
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
                        <button
                          className={`sentence-play ${index === currentIndex && playing ? "active" : ""}`}
                          onClick={(event) => {
                            event.stopPropagation();
                            playAt(index, "single");
                          }}
                          disabled={
                            !article.audioTrackReady ||
                            sentence.audioStartMs == null ||
                            sentence.audioEndMs == null
                          }
                          aria-label={
                            article.audioTrackReady
                              ? `播放第 ${index + 1} 句`
                              : `第 ${index + 1} 句音轨生成中`
                          }
                          title={article.audioTrackReady ? "播放这一句" : "连续音轨生成中"}
                        >
                          {loadingIndex === index ? (
                            <LoaderCircle className="spin" size={13} />
                          ) : article.audioTrackReady ? (
                            <Volume2 size={14} />
                          ) : (
                            <LoaderCircle className="spin" size={13} />
                          )}
                        </button>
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

      <audio
        ref={audioRef}
        src={
          article.audioTrackReady
            ? `/api/audio-track/${id}?v=${encodeURIComponent(article.audioRevision || "current")}`
            : undefined
        }
        preload="auto"
        onEnded={() => setPlaying(false)}
        onTimeUpdate={onTimeUpdate}
        onWaiting={() => currentIndex >= 0 && setLoadingIndex(currentIndex)}
        onPause={() => setPlaying(false)}
        onPlaying={() => {
          setLoadingIndex(null);
          setPlaying(true);
        }}
        onError={() => {
          setLoadingIndex(null);
          setPlaying(false);
        }}
      />
      {narrationControlsVisible && (
        <div className="audio-dock">
          <button
            className="dock-play"
            onClick={() => {
              if (playing) audioRef.current?.pause();
              else playAt(currentIndex >= 0 ? currentIndex : 0, "continuous");
            }}
            disabled={!article.audioTrackReady}
            aria-label={playing ? "暂停" : "播放"}
          >
            {loadingIndex !== null ? (
              <LoaderCircle className="spin" />
            ) : playing ? (
              <Pause fill="currentColor" />
            ) : (
              <Play fill="currentColor" />
            )}
          </button>
          <div className="dock-copy">
            <strong>{currentIndex >= 0 ? `第 ${currentIndex + 1} 句` : "全文跟读"}</strong>
            <span>
              {currentIndex >= 0
                ? sentences[currentIndex]?.sourceText.slice(0, 55)
                : hasPlayableAudio
                  ? "点按播放，逐句高亮并自动滚动"
                  : "男声音频正在后台生成，可先阅读正文"}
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
      )}

      {selected && (
        <div
          className="sheet-backdrop"
          onClick={() => {
            stopPronunciation();
            setSelected(null);
          }}
        >
          <aside className="lookup-sheet" onClick={(event) => event.stopPropagation()}>
            <div className="sheet-handle" />
            <button
              className="sheet-close"
              onClick={() => {
                stopPronunciation();
                setSelected(null);
              }}
            >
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
                    onClick={pronounceLookup}
                    disabled={pronunciationBusy}
                    aria-label={`播放 ${lookup.lemma} 的发音`}
                  >
                    {pronunciationBusy ? (
                      <LoaderCircle className="spin" size={21} />
                    ) : (
                      <Volume2 size={21} />
                    )}
                  </button>
                </div>
                <div className="lookup-meaning">
                  <span>本句释义</span>
                  <strong>{lookup.meaningZh}</strong>
                </div>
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
