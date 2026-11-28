import { NextResponse } from "next/server";
import { getServerSession } from "next-auth/next";
import { authOptions } from "@/lib/auth";
import { query } from "@/lib/db";
import { publishPostToX } from "@/lib/x-publish";
import { REPLY_RULES } from "@/lib/reply-rules";

// POST /api/replies/publish — Immediately publish an approved reply to X
export async function POST(request: Request) {
  try {
    const session = await getServerSession(authOptions);
    const userId = (session?.user as any)?.id;

    if (!userId) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { id, content, media_ids } = await request.json();
    if (!id) {
      return NextResponse.json({ error: "Missing post ID" }, { status: 400 });
    }

    const postRows = await query(
      "SELECT * FROM public.posts WHERE id = $1 AND user_id = $2",
      [id, userId]
    );
    const post = postRows[0];
    if (!post) {
      return NextResponse.json({ error: "Post not found" }, { status: 404 });
    }
    if (post.status === "posted") {
      return NextResponse.json({ error: "This reply has already been posted." }, { status: 400 });
    }

    // Quota check
    const users = await query(
      "SELECT posts_used_this_cycle, monthly_post_quota FROM public.users WHERE id = $1",
      [userId]
    );
    const user = users[0];
    if (!user || user.posts_used_this_cycle >= user.monthly_post_quota) {
      return NextResponse.json(
        { error: "Post quota exceeded. Upgrade your plan to continue posting." },
        { status: 403 }
      );
    }

    const replyTo = post.metadata?.reply_to;
    const inReplyToTweetId: string | null = replyTo?.tweet_id ?? null;
    const targetAuthorId: string | null = replyTo?.author_id ?? null;

    // Enforce Rule 6 right before publishing
    if (inReplyToTweetId) {
      const dupes = await query(
        `SELECT id FROM public.posts
         WHERE user_id = $1
           AND id <> $2
           AND status = 'posted'
           AND metadata->'reply_to'->>'tweet_id' = $3
         LIMIT 1`,
        [userId, id, inReplyToTweetId]
      );
      if (dupes.length > 0) {
        return NextResponse.json(
          { error: "You have already replied to this exact post." },
          { status: 400 }
        );
      }
    }

    if (targetAuthorId) {
      const recentAuthorReplies = await query(
        `SELECT COUNT(*)::int AS cnt FROM public.posts
         WHERE user_id = $1
           AND id <> $2
           AND status = 'posted'
           AND metadata->'reply_to'->>'author_id' = $3
           AND updated_at >= now() - interval '24 hours'`,
        [userId, id, targetAuthorId]
      );
      if ((recentAuthorReplies[0]?.cnt ?? 0) >= REPLY_RULES.MAX_REPLIES_PER_ACCOUNT_24H) {
        return NextResponse.json(
          { error: "You have already replied to this account 3 times in the last 24 hours." },
          { status: 400 }
        );
      }
    }

    const finalContent = typeof content === "string" && content.trim() ? content.trim() : post.content;

    // Persist any edits or media links before publishing
    await query(
      `UPDATE public.posts
       SET content = $1, contains_link = $2, updated_at = now()
       WHERE id = $3 AND user_id = $4`,
      [finalContent, finalContent.includes("http"), id, userId]
    );

    if (Array.isArray(media_ids)) {
      await query("DELETE FROM public.post_media WHERE post_id = $1", [id]);
      for (let i = 0; i < media_ids.length; i++) {
        await query(
          "INSERT INTO public.post_media (post_id, media_id, position) VALUES ($1, $2, $3)",
          [id, media_ids[i], i]
        );
      }
    }

    const { tweetId } = await publishPostToX({
      userId,
      postId: id,
      content: finalContent,
      inReplyToTweetId,
    });

    await query(
      `UPDATE public.posts
       SET status = 'posted', x_post_id = $1, error_message = null, updated_at = now()
       WHERE id = $2 AND user_id = $3`,
      [tweetId, id, userId]
    );

    await query(
      `UPDATE public.users
       SET posts_used_this_cycle = posts_used_this_cycle + 1
       WHERE id = $1`,
      [userId]
    );

    return NextResponse.json({ success: true, x_post_id: tweetId });
  } catch (err: unknown) {
    console.error("POST /api/replies/publish error:", err);
    const message = err instanceof Error ? err.message : "Failed to publish reply";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
