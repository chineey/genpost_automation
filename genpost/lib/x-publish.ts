import { query } from "./db";
import { getValidXToken } from "./x-oauth";

// ─── Helper: upload media to X API v2 using chunked upload ───────────────────
export async function uploadMediaToX(
  url: string,
  type: string,
  sizeBytes: number,
  accessToken: string
): Promise<string> {
  console.log(`[XPublish] Downloading media from ${url} (${sizeBytes} bytes)...`);
  const mediaResponse = await fetch(url);
  if (!mediaResponse.ok) {
    throw new Error(`Failed to download media: ${mediaResponse.statusText}`);
  }
  const arrayBuffer = await mediaResponse.arrayBuffer();
  const buffer = Buffer.from(arrayBuffer);

  const detectedType = mediaResponse.headers.get("content-type")?.split(";")[0]?.trim();
  const mediaType = detectedType || (type === "video" ? "video/mp4" : "image/jpeg");
  const mediaCategory =
    type === "video" ? "tweet_video" : mediaType === "image/gif" ? "tweet_gif" : "tweet_image";

  // 1. INITIALIZE
  const initRes = await fetch("https://api.x.com/2/media/upload/initialize", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      total_bytes: buffer.length,
      media_type: mediaType,
      media_category: mediaCategory,
    }),
  });

  if (!initRes.ok) {
    const errText = await initRes.text();
    throw new Error(`X Media INIT failed (${initRes.status}): ${errText}`);
  }

  const initData = await initRes.json();
  const mediaIdStr: string | undefined = initData?.data?.id ?? initData?.media_id_string ?? initData?.id;
  if (!mediaIdStr) {
    throw new Error(`X Media INIT returned no media id: ${JSON.stringify(initData)}`);
  }

  // 2. APPEND (1MB chunks)
  const chunkSize = 1 * 1024 * 1024;
  let segmentIndex = 0;
  for (let offset = 0; offset < buffer.length; offset += chunkSize) {
    const chunk = buffer.subarray(offset, Math.min(offset + chunkSize, buffer.length));
    const formData = new FormData();
    formData.append("segment_index", segmentIndex.toString());
    formData.append("media", new Blob([chunk], { type: mediaType }));

    const appendRes = await fetch(`https://api.x.com/2/media/upload/${mediaIdStr}/append`, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}` },
      body: formData,
    });

    if (!appendRes.ok) {
      const errText = await appendRes.text();
      throw new Error(`X Media APPEND chunk ${segmentIndex} failed (${appendRes.status}): ${errText}`);
    }
    segmentIndex++;
  }

  // 3. FINALIZE
  const finalizeRes = await fetch(`https://api.x.com/2/media/upload/${mediaIdStr}/finalize`, {
    method: "POST",
    headers: { Authorization: `Bearer ${accessToken}` },
  });

  if (!finalizeRes.ok) {
    const errText = await finalizeRes.text();
    throw new Error(`X Media FINALIZE failed (${finalizeRes.status}): ${errText}`);
  }

  const finalizeData = await finalizeRes.json();

  // 4. STATUS check (polls processing status if it has processing_info)
  let processingInfo = finalizeData?.data?.processing_info ?? finalizeData?.processing_info;
  if (processingInfo) {
    let state = processingInfo.state;
    let checkAfterSecs = processingInfo.check_after_secs || 5;

    while (state === "pending" || state === "in_progress") {
      await new Promise((resolve) => setTimeout(resolve, checkAfterSecs * 1000));

      const statusParams = new URLSearchParams({
        command: "STATUS",
        media_id: mediaIdStr,
      });

      const statusRes = await fetch(`https://api.x.com/2/media/upload?${statusParams.toString()}`, {
        method: "GET",
        headers: { Authorization: `Bearer ${accessToken}` },
      });

      if (!statusRes.ok) {
        const errText = await statusRes.text();
        throw new Error(`X Media STATUS check failed (${statusRes.status}): ${errText}`);
      }

      const statusData = await statusRes.json();
      processingInfo = statusData?.data?.processing_info ?? statusData?.processing_info;
      state = processingInfo?.state;
      checkAfterSecs = processingInfo?.check_after_secs || 5;

      if (processingInfo?.error) {
        throw new Error(`X Media processing error: ${processingInfo.error.message}`);
      }
    }
  }

  return mediaIdStr;
}

// ─── Publish a single post (or reply) to X ──────────────────────────────────
export async function publishPostToX(params: {
  userId: string;
  postId: string;
  content: string;
  inReplyToTweetId?: string | null;
}): Promise<{ tweetId: string | null }> {
  const { userId, postId, content, inReplyToTweetId } = params;

  const accessToken = await getValidXToken(userId);

  const mediaRows = await query(
    `SELECT m.url, m.type, m.size_bytes FROM public.post_media pm
     JOIN public.media m ON pm.media_id = m.id
     WHERE pm.post_id = $1
     ORDER BY pm.position ASC`,
    [postId]
  );

  const mediaIds: string[] = [];
  for (const media of mediaRows) {
    const mediaIdStr = await uploadMediaToX(
      media.url,
      media.type,
      media.size_bytes || 0,
      accessToken
    );
    mediaIds.push(mediaIdStr);
  }

  const tweetBody: Record<string, any> = { text: content };
  if (mediaIds.length > 0) {
    tweetBody.media = { media_ids: mediaIds };
  }
  if (inReplyToTweetId) {
    tweetBody.reply = { in_reply_to_tweet_id: inReplyToTweetId };
  }

  const xResponse = await fetch("https://api.x.com/2/tweets", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(tweetBody),
  });

  if (!xResponse.ok) {
    const errorBody = await xResponse.text();
    throw new Error(`X API ${xResponse.status}: ${errorBody}`);
  }

  const result = await xResponse.json();
  return { tweetId: result?.data?.id ?? null };
}
