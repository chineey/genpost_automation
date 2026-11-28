"use client";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  Brain,
  CalendarClock,
  CheckCircle2,
  ExternalLink,
  Eye,
  Heart,
  ImagePlus,
  Loader2,
  MessageCircle,
  MessageSquareReply,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  X,
} from "lucide-react";
import { SUGGESTED_TOPICS } from "@/lib/gemini";

interface MediaItem {
  id: string;
  url: string;
  fileKey: string;
  type: "image" | "video";
  position: number;
}

interface ReplyTargetMeta {
  tweet_id: string;
  author_id: string;
  author_username: string;
  author_name: string;
  author_profile_image_url?: string | null;
  text: string;
  created_at: string;
  impressions: number;
  likes: number;
  replies: number;
  retweets: number;
}

interface ReplyDraft {
  id: string;
  content: string;
  status: "draft" | "approved" | "posted" | "failed";
  scheduled_time: string | null;
  x_post_id: string | null;
  metadata?: {
    is_reply?: boolean;
    reply_to?: ReplyTargetMeta;
  };
  media?: MediaItem[];
}

function Step({
  n,
  title,
  hint,
  children,
}: {
  n: number;
  title: React.ReactNode;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="panel p-6">
      <h2 className="flex items-center gap-3 text-lg font-semibold">
        <span className="grid size-7 shrink-0 place-items-center rounded-full bg-ink text-sm text-ink-foreground">
          {n}
        </span>
        {title}
      </h2>
      {hint ? (
        <p className="mt-1 mb-4 ml-10 text-sm text-muted-foreground">{hint}</p>
      ) : (
        <div className="mb-4" />
      )}
      {children}
    </div>
  );
}

function formatRelativeAge(isoDate: string): string {
  const diffMs = Date.now() - new Date(isoDate).getTime();
  const mins = Math.max(1, Math.floor(diffMs / 60_000));
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}K`;
  return String(n);
}

function ReplyPreviewCard({
  draft,
  onUpdated,
  onRemoved,
}: {
  draft: ReplyDraft;
  onUpdated: (id: string, patch: Partial<ReplyDraft>) => void;
  onRemoved: (id: string) => void;
}) {
  const [content, setContent] = useState(draft.content);
  const [scheduledTime, setScheduledTime] = useState(
    draft.scheduled_time ? new Date(draft.scheduled_time).toISOString().slice(0, 16) : ""
  );
  const [media, setMedia] = useState<MediaItem[]>(draft.media ?? []);
  const [uploading, setUploading] = useState(false);
  const [busyAction, setBusyAction] = useState<"schedule" | "publish" | "save" | "delete" | null>(null);
  const [cardError, setCardError] = useState<string | null>(null);
  const [cardNotice, setCardNotice] = useState<string | null>(null);

  const target = draft.metadata?.reply_to;
  const isOverLimit = content.length > 280;
  const hasVideo = media.length > 0 && media[0].type === "video";
  const isPosted = draft.status === "posted";

  async function handleUpload(files: File[]) {
    setUploading(true);
    setCardError(null);
    try {
      const results = await Promise.all(
        files.map(async (file) => {
          const formData = new FormData();
          formData.append("file", file);
          const res = await fetch("/api/media/upload", { method: "POST", body: formData });
          if (!res.ok) {
            const err = await res.json();
            throw new Error(err.error || `Failed to upload ${file.name}`);
          }
          return res.json();
        })
      );

      const newItems: MediaItem[] = results.map((f, idx) => ({
        id: f.id,
        url: f.url,
        fileKey: f.fileKey,
        type: f.type,
        position: media.length + idx,
      }));

      setMedia((prev) => {
        const combined = [...prev, ...newItems];
        const video = combined.find((m) => m.type === "video");
        return video ? [video] : combined.slice(0, 4);
      });
    } catch (err: any) {
      setCardError(err.message || "Media upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function handleSchedule() {
    if (!content.trim()) {
      setCardError("Reply cannot be empty.");
      return;
    }
    if (!scheduledTime) {
      setCardError("Pick a date and time to schedule this reply.");
      return;
    }
    setBusyAction("schedule");
    setCardError(null);
    setCardNotice(null);
    try {
      const iso = new Date(scheduledTime).toISOString();
      const res = await fetch("/api/posts", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: draft.id,
          content: content.trim(),
          scheduled_time: iso,
          status: "approved",
          media_ids: media.map((m) => m.id),
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error ?? "Failed to schedule reply.");
      }
      onUpdated(draft.id, { content: content.trim(), scheduled_time: iso, status: "approved", media });
      setCardNotice(`Scheduled for ${new Date(iso).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })}`);
    } catch (err: any) {
      setCardError(err.message);
    } finally {
      setBusyAction(null);
    }
  }

  async function handlePostNow() {
    if (!content.trim()) {
      setCardError("Reply cannot be empty.");
      return;
    }
    setBusyAction("publish");
    setCardError(null);
    setCardNotice(null);
    try {
      const res = await fetch("/api/replies/publish", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: draft.id,
          content: content.trim(),
          media_ids: media.map((m) => m.id),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error ?? "Failed to post reply.");
      }
      onUpdated(draft.id, {
        content: content.trim(),
        status: "posted",
        x_post_id: data.x_post_id ?? null,
        media,
      });
      setCardNotice("Reply published to X!");
    } catch (err: any) {
      setCardError(err.message);
    } finally {
      setBusyAction(null);
    }
  }

  async function handleDiscard() {
    setBusyAction("delete");
    try {
      await fetch(`/api/posts?id=${draft.id}`, { method: "DELETE" });
      onRemoved(draft.id);
    } finally {
      setBusyAction(null);
    }
  }

  return (
    <div className="panel space-y-4 p-5">
      {/* Original X post being replied to */}
      {target && (
        <div className="rounded-xl border bg-background p-4">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-foreground">{target.author_name}</span>
              <span className="text-muted-foreground">@{target.author_username}</span>
              <span className="text-muted-foreground">· {formatRelativeAge(target.created_at)}</span>
            </div>
            <a
              href={`https://x.com/${target.author_username}/status/${target.tweet_id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-primary hover:underline"
            >
              View post <ExternalLink className="size-3" />
            </a>
          </div>
          <p className="text-sm break-words whitespace-pre-line">{target.text}</p>
          <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1">
              <Eye className="size-3.5" /> {formatCompact(target.impressions)} views
            </span>
            <span className="inline-flex items-center gap-1">
              <Heart className="size-3.5" /> {formatCompact(target.likes)} likes
            </span>
            <span className="inline-flex items-center gap-1">
              <MessageCircle className="size-3.5" /> {formatCompact(target.replies)} comments
            </span>
          </div>
        </div>
      )}

      {/* Generated reply editor */}
      <div>
        <div className="mb-1.5 flex items-center justify-between text-xs">
          <span className="font-semibold text-foreground">Your reply</span>
          <span className={isOverLimit ? "text-destructive" : "text-muted-foreground"}>
            {content.length}/280
          </span>
        </div>
        <textarea
          className="field min-h-24"
          value={content}
          disabled={isPosted || !!busyAction}
          onChange={(e) => setContent(e.target.value)}
        />
      </div>

      {/* Media previews */}
      {media.length > 0 && (
        <div className={`grid gap-2 ${media.length === 1 ? "grid-cols-1 max-w-xs" : "grid-cols-2 max-w-md"}`}>
          {media.map((m) => (
            <div key={m.id} className="relative overflow-hidden rounded-lg border bg-muted">
              {m.type === "video" ? (
                <video src={m.url} controls className="max-h-44 w-full object-cover" />
              ) : (
                <img src={m.url} alt="Attached media" className="h-32 w-full object-cover" />
              )}
              {!isPosted && (
                <button
                  onClick={() => setMedia((prev) => prev.filter((item) => item.id !== m.id))}
                  className="absolute top-1.5 right-1.5 grid size-6 place-items-center rounded-full bg-ink/80 text-ink-foreground hover:bg-ink"
                  aria-label="Remove media"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {cardError && (
        <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          {cardError}
        </div>
      )}

      {cardNotice && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-success/15 px-3 py-2 text-xs text-success">
          <span className="inline-flex items-center gap-1.5">
            <CheckCircle2 className="size-3.5" />
            {cardNotice}
          </span>
          {draft.x_post_id && (
            <a
              href={`https://x.com/i/web/status/${draft.x_post_id}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 font-semibold underline"
            >
              View reply on X <ExternalLink className="size-3" />
            </a>
          )}
        </div>
      )}

      {/* Action bar */}
      {!isPosted && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <div className="flex flex-wrap items-center gap-2">
            {!hasVideo && media.length < 4 && (
              <label className={`btn btn-ghost cursor-pointer px-3 py-1.5 text-xs ${uploading ? "pointer-events-none opacity-60" : ""}`}>
                <input
                  type="file"
                  multiple
                  hidden
                  accept="image/*,video/*"
                  disabled={uploading || !!busyAction}
                  onChange={(e) => {
                    if (e.target.files?.length) handleUpload(Array.from(e.target.files));
                    e.target.value = "";
                  }}
                />
                {uploading ? <Loader2 className="size-3.5 animate-spin" /> : <ImagePlus className="size-3.5" />}
                Add media
              </label>
            )}
            <input
              type="datetime-local"
              className="field !w-auto !py-1.5 !text-xs"
              value={scheduledTime}
              onChange={(e) => setScheduledTime(e.target.value)}
            />
            <button
              onClick={handleSchedule}
              disabled={!!busyAction || isOverLimit || !scheduledTime}
              className="btn btn-ghost px-3 py-1.5 text-xs"
            >
              {busyAction === "schedule" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <CalendarClock className="size-3.5" />
              )}
              Schedule
            </button>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={handleDiscard}
              disabled={!!busyAction}
              className="rounded-lg p-2 text-destructive hover:bg-destructive/10"
              aria-label="Discard reply"
            >
              {busyAction === "delete" ? <Loader2 className="size-4 animate-spin" /> : <Trash2 className="size-4" />}
            </button>
            <button
              onClick={handlePostNow}
              disabled={!!busyAction || isOverLimit || uploading}
              className="btn btn-loud px-4 py-1.5 text-xs"
            >
              {busyAction === "publish" ? (
                <Loader2 className="size-3.5 animate-spin" />
              ) : (
                <Send className="size-3.5" />
              )}
              Approve &amp; Post Now
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

export default function ReplyPage() {
  const [selectedTopics, setSelectedTopics] = useState<string[]>([]);
  const [customTopic, setCustomTopic] = useState("");
  const [keywords, setKeywords] = useState<string[]>([]);
  const [keywordInput, setKeywordInput] = useState("");
  const [count, setCount] = useState(5);
  const [additionalContext, setAdditionalContext] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [infoMessage, setInfoMessage] = useState("");
  const [stats, setStats] = useState<{ scanned: number; eligible: number } | null>(null);
  const [drafts, setDrafts] = useState<ReplyDraft[]>([]);
  const resultsRef = useRef<HTMLElement | null>(null);

  const [amnesiaStatus, setAmnesiaStatus] = useState<{
    loading: boolean;
    connected: boolean;
    email?: string | null;
  }>({ loading: true, connected: false });

  useEffect(() => {
    fetch("/api/amnesia/connect")
      .then((r) => r.json())
      .then((data) =>
        setAmnesiaStatus({ loading: false, connected: !!data.connected, email: data.email ?? null })
      )
      .catch(() => setAmnesiaStatus({ loading: false, connected: false }));
  }, []);

  function toggleTopic(topic: string) {
    setSelectedTopics((prev) =>
      prev.includes(topic) ? prev.filter((t) => t !== topic) : [...prev, topic]
    );
  }

  function addCustomTopic() {
    const t = customTopic.trim();
    if (t && !selectedTopics.includes(t)) {
      setSelectedTopics((prev) => [...prev, t]);
      setCustomTopic("");
    }
  }

  function addKeyword() {
    const k = keywordInput.trim();
    if (k && !keywords.includes(k)) {
      setKeywords((prev) => [...prev, k]);
      setKeywordInput("");
    }
  }

  async function handleRunReply() {
    const pendingTopic = customTopic.trim();
    const pendingKeyword = keywordInput.trim();
    const finalTopics =
      pendingTopic && !selectedTopics.includes(pendingTopic)
        ? [...selectedTopics, pendingTopic]
        : selectedTopics;
    const finalKeywords =
      pendingKeyword && !keywords.includes(pendingKeyword)
        ? [...keywords, pendingKeyword]
        : keywords;

    if (pendingTopic) {
      setSelectedTopics(finalTopics);
      setCustomTopic("");
    }
    if (pendingKeyword) {
      setKeywords(finalKeywords);
      setKeywordInput("");
    }

    if (finalTopics.length === 0 && finalKeywords.length === 0) {
      setError("Add a keyword, select a topic, or use both.");
      return;
    }

    setLoading(true);
    setError("");
    setInfoMessage("");
    setStats(null);

    try {
      const res = await fetch("/api/replies/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          topics: finalTopics,
          keywords: finalKeywords,
          count,
          additionalContext,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error === "quota_exceeded" ? data.message : (data.error ?? "Failed to find posts."));
        return;
      }

      setStats({ scanned: data.scanned ?? 0, eligible: data.eligible ?? 0 });
      setDrafts(data.replies ?? []);
      if (data.message) {
        setInfoMessage(data.message);
      }
      setTimeout(() => {
        resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 100);
    } catch {
      setError("Network error. Please check your connection.");
    } finally {
      setLoading(false);
    }
  }

  const customSelectedTopics = selectedTopics.filter((t) => !SUGGESTED_TOPICS.includes(t));

  return (
    <div className="mx-auto max-w-3xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-3xl font-bold">Reply to posts</h1>
          <p className="text-muted-foreground">
            Find high-engagement posts on X, preview AI replies, then edit, schedule, or post immediately.
          </p>
        </div>
        {!amnesiaStatus.loading && (
          <Link href="/dashboard/settings" className="chip">
            <Brain className="size-4 text-primary" />
            {amnesiaStatus.connected ? (
              <>
                Amnesia: <b>connected</b>
                {amnesiaStatus.email ? ` (${amnesiaStatus.email})` : ""}
                <span className="size-2 rounded-full bg-success" />
              </>
            ) : (
              <>Connect Amnesia in Settings →</>
            )}
          </Link>
        )}
      </div>

      {/* Built-in eligibility rules summary */}
      <div className="mt-6 rounded-xl border bg-muted/40 p-4 text-xs text-muted-foreground">
        <p className="mb-1.5 flex items-center gap-1.5 font-semibold text-foreground">
          <ShieldCheck className="size-4 text-primary" />
          Built-in reply filters (always enforced)
        </p>
        <ul className="grid gap-1 sm:grid-cols-2">
          <li>• Reads at most 15 posts per click</li>
          <li>• At most 16 hours old</li>
          <li>• At least 1,000 impressions &amp; 30 likes</li>
          <li>• At most 350 comments</li>
          <li>• Original posts only (no retweets, replies, or ads)</li>
          <li>• No politics, religion, tragedy, death, sensitive news, or adult content</li>
          <li>• Never replies twice to a post &amp; &lt;3 replies per account in 24h</li>
        </ul>
      </div>

      <div className="mt-6 space-y-4">
        <Step
          n={1}
          title={
            <>
              Topics{" "}
              <span className="text-sm font-normal text-muted-foreground">optional</span>
            </>
          }
          hint="Pick topics, or skip and use keywords below (or use both)."
        >
          <div className="flex flex-wrap gap-2">
            {SUGGESTED_TOPICS.map((t) => (
              <button
                key={t}
                onClick={() => toggleTopic(t)}
                className={`chip ${selectedTopics.includes(t) ? "chip-on" : ""}`}
              >
                {t}
              </button>
            ))}
            {customSelectedTopics.map((t) => (
              <span key={t} className="chip chip-on cursor-default">
                {t}
                <button onClick={() => toggleTopic(t)} aria-label={`Remove ${t}`}>
                  <X className="size-3" />
                </button>
              </span>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addCustomTopic();
              }}
              className="flex items-center gap-1 rounded-full border border-dashed px-2"
            >
              <input
                value={customTopic}
                onChange={(e) => setCustomTopic(e.target.value)}
                placeholder="Custom topic"
                className="w-32 bg-transparent py-1 text-sm outline-none"
              />
              <button type="submit" aria-label="Add topic">
                <Plus className="size-4 text-primary" />
              </button>
            </form>
          </div>
        </Step>

        <Step
          n={2}
          title={
            <>
              Keywords{" "}
              <span className="text-sm font-normal text-muted-foreground">optional</span>
            </>
          }
          hint="Add specific words or phrases to search on X. Use keywords alone, topics alone, or both."
        >
          <div className="flex flex-wrap gap-2">
            {keywords.map((k) => (
              <span key={k} className="chip chip-on cursor-default">
                {k}
                <button
                  onClick={() => setKeywords((prev) => prev.filter((item) => item !== k))}
                  aria-label={`Remove ${k}`}
                >
                  <X className="size-3" />
                </button>
              </span>
            ))}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                addKeyword();
              }}
              className="flex items-center gap-1 rounded-full border border-dashed px-2"
            >
              <input
                value={keywordInput}
                onChange={(e) => setKeywordInput(e.target.value)}
                placeholder="Add keyword…"
                className="w-36 bg-transparent py-1 text-sm outline-none"
              />
              <button type="submit" aria-label="Add keyword">
                <Plus className="size-4 text-primary" />
              </button>
            </form>
          </div>
        </Step>

        <Step
          n={3}
          title={
            <>
              How many replies?{" "}
              <span className="ml-auto font-display text-3xl text-primary">{count}</span>
            </>
          }
        >
          <input
            type="range"
            min={1}
            max={15}
            value={count}
            onChange={(e) => setCount(+e.target.value)}
            className="w-full accent-primary"
          />
          <div className="flex justify-between text-xs text-muted-foreground">
            <span>1</span>
            <span>15</span>
          </div>
        </Step>

        <Step
          n={4}
          title={
            <>
              Extra context{" "}
              <span className="text-sm font-normal text-muted-foreground">optional</span>
            </>
          }
          hint="Guide the reply tone, stance, or angle."
        >
          <textarea
            className="field min-h-20"
            value={additionalContext}
            onChange={(e) => setAdditionalContext(e.target.value)}
            placeholder="e.g. Keep replies witty, concise, and add a practical dev insight."
          />
        </Step>

        {error && (
          <div className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            <TriangleAlert className="mt-0.5 size-4 shrink-0" />
            {error}
          </div>
        )}

        <button
          disabled={loading}
          onClick={handleRunReply}
          className="btn btn-loud w-full py-4 text-base"
        >
          {loading ? (
            <>
              <Loader2 className="size-5 animate-spin" />
              Scanning X &amp; drafting replies…
            </>
          ) : (
            <>
              <MessageSquareReply className="size-5" />
              Find posts &amp; generate {count} {count === 1 ? "reply" : "replies"}
            </>
          )}
        </button>
      </div>

      {/* Preview results */}
      {(stats || infoMessage || drafts.length > 0) && (
        <section ref={resultsRef} className="mt-10 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xl font-bold">Reply previews</h2>
            {stats && (
              <span className="text-xs text-muted-foreground">
                Scanned {stats.scanned} posts · {stats.eligible} passed rules · {drafts.length} ready
              </span>
            )}
          </div>

          {infoMessage && (
            <div className="panel p-5 text-sm text-muted-foreground">{infoMessage}</div>
          )}

          {drafts.map((draft) => (
            <ReplyPreviewCard
              key={draft.id}
              draft={draft}
              onUpdated={(id, patch) =>
                setDrafts((prev) => prev.map((d) => (d.id === id ? { ...d, ...patch } : d)))
              }
              onRemoved={(id) => setDrafts((prev) => prev.filter((d) => d.id !== id))}
            />
          ))}
        </section>
      )}
    </div>
  );
}
