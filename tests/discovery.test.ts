import { describe, expect, it } from "vitest";
import { DISCOVERY_TOPICS } from "../src/shared/types";
import {
  DISCOVERY_SOURCES,
  normalizeFigureUrl,
  parseFeed,
  plainText,
  shouldKeepFigure
} from "../src/worker/discovery";

const globalVoices = DISCOVERY_SOURCES.find((source) => source.key === "global-voices")!;
const ourWorldInData = DISCOVERY_SOURCES.find((source) => source.key === "our-world-in-data")!;
const voaHealth = DISCOVERY_SOURCES.find((source) => source.key === "voa-health-lifestyle")!;

describe("discovery feeds", () => {
  it("publishes health and environment topics without business", () => {
    expect(DISCOVERY_TOPICS).toEqual([
      "world", "technology", "science", "health", "environment", "culture", "lifestyle"
    ]);
    expect(DISCOVERY_TOPICS).not.toContain("business");
  });

  it("parses RSS metadata and normalizes tracking URLs", () => {
    const result = parseFeed(`
      <rss version="2.0" xmlns:dc="http://purl.org/dc/elements/1.1/">
        <channel><item>
          <title><![CDATA[A story about digital culture]]></title>
          <link>https://globalvoices.org/story/?utm_source=test#section</link>
          <guid>story-1</guid>
          <dc:creator>Jane Writer</dc:creator>
          <pubDate>Mon, 10 Aug 2026 04:52:41 +0000</pubDate>
          <description><![CDATA[<p>A useful &amp; concise summary.</p>]]></description>
          <category>Digital Activism</category>
        </item></channel>
      </rss>
    `, globalVoices);

    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      externalId: "story-1",
      url: "https://globalvoices.org/story",
      author: "Jane Writer",
      summary: "A useful & concise summary."
    });
    expect(result[0].topics).toContain("technology");
  });

  it("parses Atom alternate links, authors, and dates", () => {
    const result = parseFeed(`
      <feed xmlns="http://www.w3.org/2005/Atom">
        <entry>
          <title><![CDATA[How the world is changing]]></title>
          <id>owid-1</id>
          <link rel="alternate" href="https://ourworldindata.org/example" />
          <published>2026-08-10T00:00:00.000Z</published>
          <author><name>Alex Researcher</name></author>
          <summary><![CDATA[Evidence from recent data.<br><a href="#">Continue</a>]]></summary>
        </entry>
      </feed>
    `, ourWorldInData);

    expect(result[0].title).toBe("How the world is changing");
    expect(result[0].author).toBe("Alex Researcher");
    expect(result[0].publishedAt).toBe("2026-08-10T00:00:00.000Z");
    expect(result[0].summary).toBe("Evidence from recent data. Continue");
  });

  it("skips malformed entries and safely strips feed HTML", () => {
    expect(parseFeed("<rss><channel><item><title>Missing URL</title></item></channel></rss>", globalVoices)).toEqual([]);
    expect(plainText("<style>x</style><p>Hello&nbsp;<b>world</b></p><script>bad()</script>"))
      .toBe("Hello world");
  });

  it("excludes business and macroeconomic articles", () => {
    const result = parseFeed(`
      <feed><entry>
        <title>Stock markets react to central bank interest rates</title>
        <id>business-1</id>
        <link rel="alternate" href="https://ourworldindata.org/business-example" />
        <published>2026-08-10T00:00:00.000Z</published>
        <summary>Companies and financial markets expect higher inflation.</summary>
      </entry></feed>
    `, ourWorldInData);
    expect(result).toEqual([]);
  });

  it("classifies health content as health and lifestyle", () => {
    const result = parseFeed(`
      <rss><channel><item>
        <title>Medical research finds benefits of better sleep</title>
        <link>https://learningenglish.voanews.com/a/health-example/8000000.html</link>
        <guid>health-1</guid>
        <pubDate>Mon, 10 Aug 2026 04:52:41 +0000</pubDate>
        <description>A new study examines mental health and sleep.</description>
        <category>Health &amp; Lifestyle</category>
      </item></channel></rss>
    `, voaHealth);
    expect(result[0].topics).toEqual(expect.arrayContaining(["health", "lifestyle", "science"]));
  });

  it("classifies environmental research independently from science", () => {
    const result = parseFeed(`
      <feed><entry>
        <title>What research tells us about deforestation</title>
        <id>environment-1</id>
        <link rel="alternate" href="https://ourworldindata.org/environment-example" />
        <published>2026-08-10T00:00:00.000Z</published>
        <summary>New data tracks forest loss, biodiversity, and carbon emissions.</summary>
      </entry></feed>
    `, ourWorldInData);
    expect(result[0].topics).toEqual(expect.arrayContaining(["world", "environment", "science"]));
    expect(result[0].topics).not.toContain("business");
  });

  it("keeps explanatory visuals while filtering decorative photography", () => {
    expect(shouldKeepFigure("nasa-jpl", {
      sourceUrl: "https://www.jpl.nasa.gov/images/orbit-diagram.jpg",
      altText: "Diagram showing the spacecraft orbit around Mars",
      caption: "The mission trajectory"
    })).toBe(true);
    expect(shouldKeepFigure("nasa-jpl", {
      sourceUrl: "https://www.jpl.nasa.gov/images/researcher.jpg",
      altText: "Portrait of the lead researcher",
      caption: "Project scientist Jane Doe"
    })).toBe(false);
  });

  it("keeps described OWID figures and requests a bounded image width", () => {
    const sourceUrl = "https://ourworldindata.org/cdn-cgi/imagedelivery/example/w=2550";
    expect(shouldKeepFigure("our-world-in-data", {
      sourceUrl,
      altText: "Bar chart of global deforestation by commodity",
      caption: "Licensed CC-BY by the author Hannah Ritchie"
    })).toBe(true);
    expect(normalizeFigureUrl(sourceUrl, "https://ourworldindata.org/article"))
      .toBe("https://ourworldindata.org/cdn-cgi/imagedelivery/example/w=1350");
  });

  it("keeps OWID grapher chart snapshots whose alt is only the chart title", () => {
    const byUuid = "https://ourworldindata.org/grapher/by-uuid/019f6f3e-9a7e-720e-b961-38b0c8c23b38.png";
    // Grapher 快照的 alt 只有标题、URL 不含通用关键词，旧逻辑会误删。
    expect(shouldKeepFigure("our-world-in-data", {
      sourceUrl: byUuid,
      altText: "Countries with an elected parliament and government",
      caption: ""
    })).toBe(true);
    // by-uuid 导出支持 imWidth 高清参数。
    expect(normalizeFigureUrl(byUuid, "https://ourworldindata.org/the-rise-of-electoral-democracy"))
      .toBe(`${byUuid}?imWidth=1350`);
  });

  it("strips query params from OWID slug grapher PNGs, which reject any params", () => {
    const slug = "https://ourworldindata.org/grapher/population-peak-status.png";
    // slug 版 PNG 只接受无参请求；带 imWidth/country/tab 会返回 500，且 &amp; 实体会污染参数。
    expect(shouldKeepFigure("our-world-in-data", {
      sourceUrl: `${slug}?tab=chart&country=ESP~KOR~JPN`,
      altText: "Share of countries past peak population",
      caption: ""
    })).toBe(true);
    expect(normalizeFigureUrl(`${slug}?tab=chart&country=ESP~KOR~JPN&mapSelect=ESP`, "https://ourworldindata.org/peak"))
      .toBe(slug);
    expect(normalizeFigureUrl(`${slug}?imWidth=1350`, "https://ourworldindata.org/peak")).toBe(slug);
  });

  it("still rejects OWID decorative images even under the grapher host", () => {
    expect(shouldKeepFigure("our-world-in-data", {
      sourceUrl: "https://ourworldindata.org/uploads/2026/08/author-avatar.png",
      altText: "Portrait of the author",
      caption: "Headshot"
    })).toBe(false);
  });

  it("rejects non-HTTPS figure URLs", () => {
    expect(() => normalizeFigureUrl("http://ourworldindata.org/chart.png", "https://ourworldindata.org/article"))
      .toThrow("HTTPS");
  });
});
