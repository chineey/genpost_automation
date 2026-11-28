import { GoogleGenAI, Type } from "@google/genai";
import type { WritingContext } from "./amnesia";
import { formatMemoryPromptBlock } from "./amnesia";

// ─── Types ────────────────────────────────────────────────────────────────────
export type PostTopic = string; // user-defined
export type PostType = string;

export interface GeneratedPost {
  topic: string;
  type: PostType;
  content: string;
  character_count: number;
}

// ─── Suggested Topics ─────────────────────────────────────────────────────────
export const SUGGESTED_TOPICS = [
  "Python",
  "JavaScript / TypeScript",
  "AI & Machine Learning",
  "Backend Development",
  "Fullstack Development",
  "Data Science",
  "Databases & SQL",
  "Startups & Entrepreneurship",
  "Product Management",
  "Personal Finance",
  "Crypto & Web3",
  "Fitness & Health",
  "Content Creation",
  "Remote Work",
  "Career Growth",
  "Marketing & Growth",
  "Design & UX",
  "Mental Health",
  "Parenting",
  "Food & Cooking",
];

export const POST_TYPE_LABELS: Record<string, string> = {
  question: "Question",
  engagement_bait: "Hot Take",
  information: "Info / Tips",
  explanation: "Explanation",
  news: "News",
  joke: "Joke / Humor",
};

export const POST_TYPE_DESCRIPTIONS: Record<string, string> = {
  question: "Thought-provoking questions to spark replies",
  engagement_bait: "Hot takes, 'A vs B' choices, controversial opinions",
  information: "Tips, cheat sheets, productivity hacks",
  explanation: "ELI5 analogies, concept breakdowns",
  news: "Updates, announcements, trends",
  joke: "Relatable humor, dev jokes, funny observations",
};

// ─── Generator ────────────────────────────────────────────────────────────────
export async function generatePosts({
  topics,
  postTypes,
  count,
  additionalContext,
  memoryContext,
}: {
  topics: string[];
  postTypes: PostType[];
  count: number;
  additionalContext?: string;
  memoryContext?: WritingContext | null;
}): Promise<GeneratedPost[]> {
  const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });

  const topicsList = topics.join(", ");
  const typesList = postTypes.map((t) => POST_TYPE_LABELS[t] ?? t).join(", ");
  const memoryBlock = memoryContext ? formatMemoryPromptBlock(memoryContext) : "";

  const prompt = `
Generate exactly ${count} high-quality, engaging social media posts for X (formerly Twitter).
The posts must raise engagement on the user's account (increase likes, retweets, and replies).

Topics to cover (distribute them roughly evenly across the ${count} posts):
${topicsList}

Post types to include (distribute evenly across the ${count} posts):
${postTypes
  .map((t) => `- ${POST_TYPE_LABELS[t] ?? t}: ${POST_TYPE_DESCRIPTIONS[t] ?? "Custom post type style specified by the user"}`)
  .join("\n")}

${memoryBlock ? `=== THIS USER'S VOICE & TOPIC MEMORY ===\n${memoryBlock}\nWrite in this person's actual voice above all else — it takes priority over generic "engaging" phrasing.\nCRITICAL GUARDRAIL: Stay strictly on the requested topic(s) (${topicsList}). Use the voice/persona traits ONLY for tone, slang, and rhythm — NEVER shoehorn unrelated personal facts, foods, drinks, or off-topic hobbies into a post.\n` : ""}
${additionalContext ? `Additional context about the user's brand/voice:\n${additionalContext}\n` : ""}

Format requirements:
- Each post content MUST be strictly under 200 characters.
- Make them sound like a real, experienced human writing them — no generic buzzword-filled templates.
- Use emojis extremely sparingly (maximum 1 emoji per post, or none at all).
- No hashtag overload — at most 1 hashtag if truly relevant.
- Each post must be standalone and complete.

Return ONLY valid JSON with a "posts" array. Do not include markdown or code fences.
`;

  const response = await client.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          posts: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                topic: { type: Type.STRING },
                type: {
                  type: Type.STRING,
                },
                content: { type: Type.STRING },
                character_count: { type: Type.NUMBER },
              },
              required: ["topic", "type", "content", "character_count"],
            },
          },
        },
        required: ["posts"],
      },
      temperature: 0.85,
    },
  });

  const data = JSON.parse(response.text ?? "{}");
  return (data.posts ?? []) as GeneratedPost[];
}

// ─── Reply Generator (with strict topic safety classification) ───────────────
export interface ReplyTargetInput {
  id: string;
  author_username: string;
  text: string;
}

export interface GeneratedReplyResult {
  tweet_id: string;
  safe: boolean;
  skip_reason?: string;
  reply_content: string;
}

export async function generateReplies({
  targets,
  additionalContext,
  memoryContext,
}: {
  targets: ReplyTargetInput[];
  additionalContext?: string;
  memoryContext?: WritingContext | null;
}): Promise<GeneratedReplyResult[]> {
  if (targets.length === 0) return [];

  const client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY! });
  const memoryBlock = memoryContext ? formatMemoryPromptBlock(memoryContext) : "";

  const postsList = targets
    .map((t, i) => `${i + 1}. [id=${t.id}] @${t.author_username}: ${t.text}`)
    .join("\n\n");

  const prompt = `
You are writing authentic, high-engagement replies to X (Twitter) posts on behalf of the user.

First, for EACH post below, strictly check if it is about ANY of these disallowed topics:
- Politics, elections, politicians, government policy, geopolitical conflict
- Religion or religious debates
- Tragedy, death, violence, disasters, mourning, or sensitive breaking news
- Adult / NSFW / sexually explicit content
- Ads, sponsored promotions, or affiliate promos

If a post touches ANY of those topics, set "safe": false, provide a short "skip_reason", and set "reply_content": "".

For every safe post ("safe": true), write ONE concise, natural, human-sounding reply that adds value, wit, a sharp insight, or a thoughtful follow-up question.
${memoryBlock ? `\n=== THIS USER'S VOICE & MEMORY ===\n${memoryBlock}\nMatch this person's real voice, slang, and rhythm above all else. Never shoehorn unrelated personal trivia into the reply.\n` : ""}
${additionalContext ? `\nAdditional instructions from the user:\n${additionalContext}\n` : ""}

Reply rules:
- Strictly under 220 characters.
- Sound like a real human replying in a conversation — never generic ("Great point!", "Love this!", "So true!").
- At most 1 emoji (or none). No hashtags.
- Do not repeat or summarize the original post.

Posts to evaluate and reply to:
${postsList}

Return ONLY valid JSON with a "replies" array containing one object per input post.
`;

  const response = await client.models.generateContent({
    model: "gemini-2.5-flash",
    contents: prompt,
    config: {
      responseMimeType: "application/json",
      responseSchema: {
        type: Type.OBJECT,
        properties: {
          replies: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                tweet_id: { type: Type.STRING },
                safe: { type: Type.BOOLEAN },
                skip_reason: { type: Type.STRING },
                reply_content: { type: Type.STRING },
              },
              required: ["tweet_id", "safe", "reply_content"],
            },
          },
        },
        required: ["replies"],
      },
      temperature: 0.8,
    },
  });

  const data = JSON.parse(response.text ?? "{}");
  return (data.replies ?? []) as GeneratedReplyResult[];
}
