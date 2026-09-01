import { ArrowRight, BookOpen, CalendarDays, Flame, Plus } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import type { DashboardData } from "../../shared/types";
import { api } from "../api";
import { ArticleCard, EmptyState, Loading, Notice, PageTitle } from "../components";

function CalendarStrip({ checkedDates }: { checkedDates: string[] }) {
  const days = useMemo(() => {
    const today = new Date();
    return Array.from({ length: 7 }, (_, index) => {
      const value = new Date(today);
      value.setDate(today.getDate() - (6 - index));
      const date = new Intl.DateTimeFormat("en-CA", {
        timeZone: "Asia/Shanghai",
        year: "numeric",
        month: "2-digit",
        day: "2-digit"
      }).format(value);
      return {
        date,
        weekday: new Intl.DateTimeFormat("zh-CN", { weekday: "narrow" }).format(value),
        day: value.getDate(),
        today: index === 6
      };
    });
  }, []);
  const checked = new Set(checkedDates);
  return (
    <div className="week-strip" aria-label="最近七天打卡">
      {days.map((day) => (
        <div className={`week-day ${day.today ? "today" : ""}`} key={day.date}>
          <span>{day.weekday}</span>
          <strong>{day.day}</strong>
          <i className={checked.has(day.date) ? "checked" : ""} />
        </div>
      ))}
    </div>
  );
}

export default function HomePage() {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<DashboardData>("/dashboard").then(setData).catch((err) => setError(err.message));
  }, []);

  if (!data && !error) return <Loading label="正在整理今天的版面…" />;
  if (error) return <Notice tone="error">{error}</Notice>;
  if (!data) return null;

  return (
    <div className="page-stack home-page">
      <section className="today-hero">
        <div className="hero-date">
          <span>{new Intl.DateTimeFormat("zh-CN", { month: "long", day: "numeric" }).format(new Date())}</span>
          <i />
          <span>{new Intl.DateTimeFormat("zh-CN", { weekday: "long" }).format(new Date())}</span>
        </div>
        <h2>{data.checkedInToday ? "今日阅读，已经完成。" : "今天，读一点真正的英文。"}</h2>
        <p>
          {data.activeArticle
            ? "上次停下的地方已经替你保留，继续完成今天的精读。"
            : "挑选一篇你感兴趣的外刊，让文字、翻译和声音在同一页相遇。"}
        </p>
        {data.activeArticle ? (
          <Link className="hero-action" to={`/read/${data.activeArticle.id}`}>
            <BookOpen size={19} />
            继续阅读
            <ArrowRight size={18} />
          </Link>
        ) : (
          <Link className="hero-action" to="/discover">
            <Plus size={19} />
            挑选今日外刊
            <ArrowRight size={18} />
          </Link>
        )}
      </section>

      <section className="streak-panel">
        <div className="streak-number">
          <Flame size={24} />
          <strong>{data.streak}</strong>
          <span>天连续阅读</span>
        </div>
        <CalendarStrip checkedDates={data.monthCheckins} />
      </section>

      <section>
        <PageTitle
          eyebrow="RECENT READING"
          title="最近文章"
          action={
            <Link to="/library" className="text-link">
              全部文章 <ArrowRight size={15} />
            </Link>
          }
        />
        <div className="article-list">
          {data.recentArticles.length ? (
            data.recentArticles.slice(0, 4).map((article) => (
              <ArticleCard key={article.id} article={article} />
            ))
          ) : (
            <EmptyState
              title="书架还是空的"
              body="从推荐文章开始，或导入 PDF、截图和照片完成第一篇外刊精读。"
              action={
                <Link to="/discover" className="button primary">
                  <Plus size={17} /> 挑选第一篇
                </Link>
              }
            />
          )}
        </div>
      </section>

      <div className="quiet-summary">
        <CalendarDays size={18} />
        <span>
          本月已打卡 <strong>{data.monthCheckins.length}</strong> 天，待复习生词{" "}
          <strong>{data.vocabularyCount}</strong> 个。
        </span>
      </div>
    </div>
  );
}
