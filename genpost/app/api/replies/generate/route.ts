import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { query } from "@/lib/db";
import { getValidXToken } from "@/lib/x-oauth";
import { getAmnesiaApiKey, getWritingContext } from "@/lib/amnesia";
import { generateReplies } from "@/lib/gemini";
import {
  isTweetEligibleForReply,
  REPLY_RULES,
  searchRecentCandidateTweets,
  type CandidateXTweet,
} from "@/lib/reply-rules";

export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;

    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const users = await query(
      "SELECT plan, monthly_post_quota, posts_used_this_cycle, x_username FROM public.users WHERE id = $1",
      [userId]
    );
    const userProfile = users[0];
    if (!userProfile) {
      return NextResponse.json({ error: "User profile not found" }, { status: 404 });
    }

    if (!userProfile.x_username) {
      return NextResponse.json(
        { error: "Connect your X account first so GenPost can read posts and reply." },
        { status: 400 }
      );
    }

    const body = await request.json();
    const {
      topics = [],
      keywords = [],
      count = 5,
      additionalContext,
    }: {
      topics?: string[];
      keywords?: string[];
      count?: number;
      additionalContext?: string;
    } = body;

    const cleanTopics = Array.isArray(topics) ? topics.map((t) => String(t).trim()).filter(Boolean) : [];
    const cleanKeywords = Array.isArray(keywords) ? keywords.map((k) => String(k).trim()).filter(Boolean) : [];

    if (cleanTopics.length === 0 && cleanKeywords.length === 0) {
      return NextResponse.json(
        { error: "Select at least one topic or add a keyword." },
        { status: 400 }
      );
    }

    const targetCount = Math.min(REPLY_RULES.MAX_POSTS_READ_PER_CLICK, Math.max(1, Number(count) || 5));

    // Check remaining quota
    const used = userProfile.posts_used_this_cycle ?? 0;
    const quota = userProfile.monthly_post_quota ?? 10;
    if (used >= quota) {
      return NextResponse.json(
        {
          error: "quota_exceeded",
          message: `You have 0 posts remaining this cycle. Upgrade your plan for more.`,
        },
        { status: 403 }
      );
    }

    // Load user's reply history from DB to enforce Rule 6:
    // - Have not already replied to that exact post
    // - Replied to that account fewer than 3 times in the last 24 hours
    const priorReplies = await query(
      `SELECT
         metadata->'reply_to'->>'tweet_id' AS tweet_id,
         metadata->'reply_to'->>'author_id' AS author_id,
         created_at
       FROM public.posts
       WHERE user_id = $1
         AND metadata->>'is_reply' = 'true'
         AND status IN ('approved', 'posted')`,
      [userId]
    );

    const alreadyRepliedTweetIds = new Set<string>();
    const authorReplyCountLast24h = new Map<string, number>();
    const cutoff24h = Date.now() - 24 * 60 * 60 * 1000;

    for (const row of priorReplies) {
      if (row.tweet_id) alreadyRepliedTweetIds.add(row.tweet_id);
      if (row.author_id && new Date(row.created_at).getTime() >= cutoff24h) {
        authorReplyCountLast24h.set(
          row.author_id,
          (authorReplyCountLast24h.get(row.author_id) ?? 0) + 1
        );
      }
    }

    // Fetch recent candidate tweets from X (strictly capped at 15 posts read per click)
    const accessToken = await getValidXToken(userId);
    const candidates = await searchRecentCandidateTweets({
      accessToken,
      topics: cleanTopics,
      keywords: cleanKeywords,
    });

    // Apply all hardcoded rules + per-author 24h cap across the batch
    const eligibleCandidates: CandidateXTweet[] = [];
    const workingAuthorCounts = new Map(authorReplyCountLast24h);
    const seenTweetIds = new Set<string>();

    for (const tweet of candidates) {
      if (seenTweetIds.has(tweet.id)) continue;
      seenTweetIds.add(tweet.id);

      const check = isTweetEligibleForReply(tweet, {
        alreadyRepliedTweetIds,
        authorReplyCountLast24h: workingAuthorCounts,
      });

      if (check.eligible) {
        eligibleCandidates.push(tweet);
        workingAuthorCounts.set(
          tweet.author_id,
          (workingAuthorCounts.get(tweet.author_id) ?? 0) + 1
        );
      }
    }

    if (eligibleCandidates.length === 0) {
      return NextResponse.json({
        replies: [],
        scanned: candidates.length,
        eligible: 0,
        generated: 0,
        message: `No eligible posts were found in ${candidates.length} ${candidates.length === 1 ? "search" : "searches"}. Try different keywords or topics.`,
      });
    }

    // Sort by engagement (likes + impressions) and take a small buffer so Gemini can filter unsafe posts
    eligibleCandidates.sort((a, b) => b.likes - a.likes || b.impressions - a.impressions);
    const candidatesForAI = eligibleCandidates.slice(0, Math.min(targetCount + 4, 24));
    const candidateMap = new Map(candidatesForAI.map((c) => [c.id, c]));

    // Pull Amnesia voice memory if connected
    const amnesiaApiKey = await getAmnesiaApiKey(userId);
    const memoryQuery = [...cleanTopics, ...cleanKeywords].join(", ");
    const memoryContext = amnesiaApiKey
      ? await getWritingContext(amnesiaApiKey, memoryQuery)
      : null;

    const generated = await generateReplies({
      targets: candidatesForAI.map((c) => ({
        id: c.id,
        author_username: c.author_username,
        text: c.text,
      })),
      additionalContext,
      memoryContext,
    });

    const amnesiaUsed = !!memoryContext;
    const insertedPosts = [];

    // Re-check per-author cap on the final selected replies
    const finalAuthorCounts = new Map(authorReplyCountLast24h);

    for (const item of generated) {
      if (insertedPosts.length >= targetCount) break;
      if (!item.safe || !item.reply_content?.trim()) continue;

      const target = candidateMap.get(item.tweet_id);
      if (!target) continue;

      const curAuthorCount = finalAuthorCounts.get(target.author_id) ?? 0;
      if (curAuthorCount >= REPLY_RULES.MAX_REPLIES_PER_ACCOUNT_24H) continue;

      const replyText = item.reply_content.trim();
      const containsLink = replyText.includes("http");
      const metadata = JSON.stringify({
        is_reply: true,
        amnesia_used: amnesiaUsed,
        topic: cleanTopics[0] ?? cleanKeywords[0] ?? "Reply",
        type: "reply",
        reply_to: {
          tweet_id: target.id,
          author_id: target.author_id,
          author_username: target.author_username,
          author_name: target.author_name,
          author_profile_image_url: target.author_profile_image_url ?? null,
          text: target.text,
          created_at: target.created_at,
          impressions: target.impressions,
          likes: target.likes,
          replies: target.replies,
          retweets: target.retweets,
        },
      });

      const rows = await query(
        `INSERT INTO public.posts (user_id, content, contains_link, status, metadata)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING *`,
        [userId, replyText, containsLink, "draft", metadata]
      );

      if (rows[0]) {
        insertedPosts.push({ ...rows[0], media: [] });
        finalAuthorCounts.set(target.author_id, curAuthorCount + 1);
      }
    }

    return NextResponse.json({
      replies: insertedPosts,
      scanned: candidates.length,
      eligible: eligibleCandidates.length,
      generated: insertedPosts.length,
      amnesiaUsed,
      ...(insertedPosts.length === 0
        ? {
            message: `No eligible posts were found in ${candidates.length} ${candidates.length === 1 ? "search" : "searches"}. Try different keywords or topics.`,
          }
        : {}),
    });
  } catch (err: unknown) {
    console.error("POST /api/replies/generate error:", err);
    const message = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
