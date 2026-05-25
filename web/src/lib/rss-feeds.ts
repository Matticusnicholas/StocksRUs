import "server-only";
import RSSParser from "rss-parser";

const parser = new RSSParser({ timeout: 10_000 });

export type FeedItem = {
  title: string;
  link: string;
  content: string;
  pubDate: string;
  source: string;
};

const FINANCIAL_FEEDS = [
  { name: "yahoo-finance", url: "https://finance.yahoo.com/news/rssindex" },
  { name: "marketwatch", url: "https://feeds.marketwatch.com/marketwatch/topstories/" },
  { name: "cnbc", url: "https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=100003114" },
  { name: "reuters-business", url: "https://www.reutersagency.com/feed/?best-topics=business-finance" },
  { name: "benzinga", url: "https://www.benzinga.com/feed" },
  { name: "investing-com", url: "https://www.investing.com/rss/news.rss" },
];

// r/wallstreetbets RSS — Reddit provides .rss for any subreddit
const WSB_FEEDS = [
  { name: "wsb-hot", url: "https://www.reddit.com/r/wallstreetbets/hot.rss?limit=25" },
  { name: "wsb-new", url: "https://www.reddit.com/r/wallstreetbets/new.rss?limit=25" },
];

export async function fetchFinancialNews(maxPerFeed = 10): Promise<FeedItem[]> {
  const items: FeedItem[] = [];
  for (const feed of FINANCIAL_FEEDS) {
    try {
      const result = await parser.parseURL(feed.url);
      for (const item of (result.items ?? []).slice(0, maxPerFeed)) {
        items.push({
          title: item.title ?? "",
          link: item.link ?? "",
          content: (item.contentSnippet ?? item.content ?? "").slice(0, 4000),
          pubDate: item.pubDate ?? item.isoDate ?? new Date().toISOString(),
          source: feed.name,
        });
      }
    } catch (e) {
      console.warn(`[rss] ${feed.name} failed:`, (e as Error).message?.slice(0, 80));
    }
  }
  return items;
}

export type WSBPost = {
  title: string;
  content: string;
  link: string;
  score: number;
  pubDate: string;
};

export async function fetchWSBPosts(): Promise<WSBPost[]> {
  // Reddit blocks default user agents on RSS. Use their JSON API instead —
  // append .json to the subreddit URL, more reliable and includes scores.
  const posts: WSBPost[] = [];
  const urls = [
    "https://www.reddit.com/r/wallstreetbets/hot.json?limit=25",
    "https://www.reddit.com/r/wallstreetbets/new.json?limit=15",
  ];
  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: { "User-Agent": "StocksRUs/1.0 (trading bot; educational)" },
        cache: "no-store",
      });
      if (!res.ok) { console.warn(`[wsb] ${res.status} from ${url}`); continue; }
      const json = await res.json() as { data?: { children?: Array<{ data: { title: string; selftext: string; permalink: string; score: number; created_utc: number } }> } };
      for (const child of json.data?.children ?? []) {
        const d = child.data;
        posts.push({
          title: d.title ?? "",
          content: (d.selftext ?? "").slice(0, 3000),
          link: `https://reddit.com${d.permalink}`,
          score: d.score ?? 0,
          pubDate: new Date((d.created_utc ?? 0) * 1000).toISOString(),
        });
      }
    } catch (e) {
      console.warn("[wsb] fetch failed:", (e as Error).message?.slice(0, 80));
    }
  }
  return posts;
}
