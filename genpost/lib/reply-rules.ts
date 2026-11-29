// ─── Hardcoded Reply Eligibility Rules ──────────────────────────────────────
// Reply to a post ONLY if ALL of these are true:
// 1. It is at most 16 hours old.
// 2. It has at least 1,000 impressions and 30 likes.
// 3. It has at most 350 comments (replies).
// 4. It is not a retweet, not itself a reply, and not an ad or promoted post.
// 5. It is not about politics, religion, tragedy, death, sensitive news, or adult content.
// 6. You have not already replied to that exact post, and you have replied to
//    that account fewer than 3 times in the last 24 hours.

export const REPLY_RULES = {
  MAX_AGE_HOURS: 16,
  MIN_IMPRESSIONS: 1000,
  MIN_LIKES: 30,
  MAX_COMMENTS: 350,
  MAX_REPLIES_PER_ACCOUNT_24H: 3,
  MAX_POSTS_READ_PER_CLICK: 15,
  CLICKS_PER_PLAN: {
    free: 3,
    starter: 10,
    growth: 20,
    agency: 60,
  },
} as const;

export function getReplyClickQuotaForPlan(plan?: string | null): number {
  const key = (plan ?? "free").toLowerCase() as keyof typeof REPLY_RULES.CLICKS_PER_PLAN;
  return REPLY_RULES.CLICKS_PER_PLAN[key] ?? REPLY_RULES.CLICKS_PER_PLAN.free;
}

export interface CandidateXTweet {
  id: string;
  text: string;
  created_at: string;
  author_id: string;
  author_username: string;
  author_name: string;
  author_profile_image_url?: string;
  impressions: number;
  likes: number;
  replies: number;
  retweets: number;
  possibly_sensitive?: boolean;
  referenced_tweets?: { type: string; id: string }[];
  in_reply_to_user_id?: string;
  promoted_metrics?: unknown;
}

const AD_OR_PROMOTED_PATTERNS = [
  /\b#ad\b/i,
  /\b#sponsored\b/i,
  /\b#promo\b/i,
  /\b#promoted\b/i,
  /\b#partner\b/i,
  /\bpaid partnership\b/i,
  /\bsponsored post\b/i,
  /\buse code\b.*\bfor \d+%\s*off\b/i,
];

// Deterministic pre-filter for disallowed topics (backed up by Gemini content safety classification).
const DISALLOWED_TOPIC_PATTERNS: RegExp[] = [
  // Politics
  /\b(election|elections|democrat|democrats|republican|republicans|senate|congress|parliament|president|presidential|prime minister|governor|ballot|voter|voting|campaign|political|politician|gop|maga|biden|trump|obama|tinubu|apc|pdp|labour party|geopolitics|sanctions|tariffs|regime)\b/i,
  // Religion
  /\b(jesus|christ|christianity|islam|muslim|quran|bible|allah|hinduism|buddhism|judaism|atheism|pastor|imam|priest|church|mosque|synagogue|blasphemy|scripture|sermon|theology|religious)\b/i,
  // Tragedy, death, violence, sensitive news
  /\b(passed away|rest in peace|\brip\b|funeral|obituary|mourning|condolences|tragedy|tragic|massacre|shooting|murder|killed|homicide|suicide|bombing|terrorist|terrorism|war crime|genocide|earthquake|plane crash|fatal|fatality|casualties|hostage|assassination|rape|sexual assault|abuse victim)\b/i,
  // Adult content
  /\b(nsfw|onlyfans|porn|pornhub|xxx|nudes|sex tape|escort|camgirl|hentai|explicit content|18\+\s*content|erotica)\b/i,
];

export function isAdOrPromoted(tweet: CandidateXTweet): boolean {
  if (tweet.promoted_metrics) return true;
  return AD_OR_PROMOTED_PATTERNS.some((re) => re.test(tweet.text));
}

export function isRetweetOrReply(tweet: CandidateXTweet): boolean {
  if (tweet.in_reply_to_user_id) return true;
  if (tweet.text.startsWith("RT @")) return true;
  if (Array.isArray(tweet.referenced_tweets)) {
    return tweet.referenced_tweets.some(
      (ref) => ref.type === "retweeted" || ref.type === "replied_to"
    );
  }
  return false;
}

export function matchesDisallowedTopic(text: string): boolean {
  return DISALLOWED_TOPIC_PATTERNS.some((re) => re.test(text));
}

export interface FilterContext {
  nowMs?: number;
  alreadyRepliedTweetIds: Set<string>;
  authorReplyCountLast24h: Map<string, number>;
}

export function isTweetEligibleForReply(
  tweet: CandidateXTweet,
  ctx: FilterContext
): { eligible: boolean; reason?: string } {
  const nowMs = ctx.nowMs ?? Date.now();
  const createdMs = new Date(tweet.created_at).getTime();

  // Rule 1: At most 16 hours old
  if (Number.isNaN(createdMs) || nowMs - createdMs > REPLY_RULES.MAX_AGE_HOURS * 60 * 60 * 1000) {
    return { eligible: false, reason: "older_than_16h" };
  }

  // Rule 2: At least 1,000 impressions and 30 likes
  if (tweet.impressions < REPLY_RULES.MIN_IMPRESSIONS) {
    return { eligible: false, reason: "low_impressions" };
  }
  if (tweet.likes < REPLY_RULES.MIN_LIKES) {
    return { eligible: false, reason: "low_likes" };
  }

  // Rule 3: At most 350 comments
  if (tweet.replies > REPLY_RULES.MAX_COMMENTS) {
    return { eligible: false, reason: "too_many_comments" };
  }

  // Rule 4: Not a retweet, not itself a reply, and not an ad or promoted post
  if (isRetweetOrReply(tweet)) {
    return { eligible: false, reason: "retweet_or_reply" };
  }
  if (isAdOrPromoted(tweet)) {
    return { eligible: false, reason: "ad_or_promoted" };
  }

  // Rule 5: Not about politics, religion, tragedy, death, sensitive news, or adult content
  if (tweet.possibly_sensitive) {
    return { eligible: false, reason: "possibly_sensitive" };
  }
  if (matchesDisallowedTopic(tweet.text)) {
    return { eligible: false, reason: "disallowed_topic" };
  }

  // Rule 6: Not already replied to this exact post, and < 3 replies to this account in last 24h
  if (ctx.alreadyRepliedTweetIds.has(tweet.id)) {
    return { eligible: false, reason: "already_replied_post" };
  }
  const authorCount = ctx.authorReplyCountLast24h.get(tweet.author_id) ?? 0;
  if (authorCount >= REPLY_RULES.MAX_REPLIES_PER_ACCOUNT_24H) {
    return { eligible: false, reason: "account_24h_limit" };
  }

  return { eligible: true };
}

/**
 * Splits compound topic labels like "JavaScript / TypeScript" or "AI & Machine Learning"
 * into clean individual search terms so X search matches real posts.
 */
function expandSearchTerms(topics: string[], keywords: string[]): string[] {
  const expanded: string[] = [];
  for (const raw of [...topics, ...keywords]) {
    const parts = raw.split(/\s*(?:\/|&|,)\s*/);
    for (const part of parts) {
      const cleaned = part.replace(/"/g, "").trim();
      if (cleaned && !expanded.includes(cleaned)) {
        expanded.push(cleaned);
      }
    }
  }
  return expanded.slice(0, 12);
}

/**
 * Fetches recent candidate posts from X API v2 matching the user's topics/keywords.
 * Strictly capped at REPLY_RULES.MAX_POSTS_READ_PER_CLICK (15 posts) per click.
 * Intentionally omits `expansions=author_id` so we do NOT pay $0.01/user for all 15 posts —
 * user details are fetched separately via `fetchUsersByIds` only for posts that pass the rules.
 */
export async function searchRecentCandidateTweets(params: {
  accessToken: string;
  topics: string[];
  keywords: string[];
}): Promise<CandidateXTweet[]> {
  const { accessToken, topics, keywords } = params;

  const terms = expandSearchTerms(topics, keywords);
  if (terms.length === 0) return [];

  const orClauses = terms.map((term) => (term.includes(" ") ? `"${term}"` : term));
  const queryStr = `(${orClauses.join(" OR ")}) -is:retweet -is:reply lang:en`;

  const startTime = new Date(
    Date.now() - REPLY_RULES.MAX_AGE_HOURS * 60 * 60 * 1000
  ).toISOString();

  const searchParams = new URLSearchParams({
    query: queryStr,
    max_results: String(REPLY_RULES.MAX_POSTS_READ_PER_CLICK),
    start_time: startTime,
    sort_order: "relevancy",
    "tweet.fields":
      "created_at,public_metrics,referenced_tweets,possibly_sensitive,author_id,in_reply_to_user_id",
  });

  const res = await fetch(
    `https://api.x.com/2/tweets/search/recent?${searchParams.toString()}`,
    {
      headers: { Authorization: `Bearer ${accessToken}` },
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`X Search API ${res.status}: ${errText}`);
  }

  const json = await res.json();
  const rawTweets: any[] = (json?.data ?? []).slice(0, REPLY_RULES.MAX_POSTS_READ_PER_CLICK);

  return rawTweets.map((t) => {
    const pm = t.public_metrics ?? {};
    return {
      id: t.id,
      text: t.text ?? "",
      created_at: t.created_at ?? "",
      author_id: t.author_id ?? "",
      author_username: "unknown",
      author_name: "Unknown",
      author_profile_image_url: undefined,
      impressions: pm.impression_count ?? 0,
      likes: pm.like_count ?? 0,
      replies: pm.reply_count ?? 0,
      retweets: pm.retweet_count ?? 0,
      possibly_sensitive: t.possibly_sensitive ?? false,
      referenced_tweets: t.referenced_tweets,
      in_reply_to_user_id: t.in_reply_to_user_id,
      promoted_metrics: t.promoted_metrics,
    };
  });
}

/**
 * Fetches user profiles ONLY for the unique author_ids of posts that passed the rules.
 */
export async function fetchUsersByIds(
  accessToken: string,
  authorIds: string[]
): Promise<Map<string, { username: string; name: string; profile_image_url?: string }>> {
  const uniqueIds = [...new Set(authorIds.filter(Boolean))].slice(0, 100);
  const map = new Map<string, { username: string; name: string; profile_image_url?: string }>();
  if (uniqueIds.length === 0) return map;

  const params = new URLSearchParams({
    ids: uniqueIds.join(","),
    "user.fields": "username,name,profile_image_url",
  });

  const res = await fetch(`https://api.x.com/2/users?${params.toString()}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!res.ok) {
    console.warn(`X Users lookup failed (${res.status}), proceeding without usernames.`);
    return map;
  }

  const json = await res.json();
  for (const u of json?.data ?? []) {
    if (u?.id) {
      map.set(u.id, {
        username: u.username ?? "unknown",
        name: u.name ?? u.username ?? "Unknown",
        profile_image_url: u.profile_image_url,
      });
    }
  }
  return map;
}
