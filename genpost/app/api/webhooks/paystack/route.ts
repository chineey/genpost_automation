import { NextResponse } from "next/server";
import { query } from "@/lib/db";
import crypto from "crypto";

// Paystack sends a webhook with X-Paystack-Signature (HMAC-SHA512)
function verifyPaystackSignature(body: string, signature: string): boolean {
  const hash = crypto
    .createHmac("sha512", process.env.PAYSTACK_SECRET_KEY!)
    .update(body)
    .digest("hex");
  return hash === signature;
}

const PLAN_MAP: Record<string, { plan: string; posts: number; replyClicks: number }> = {
  starter: { plan: "starter", posts: 30, replyClicks: 10 },
  growth: { plan: "growth", posts: 100, replyClicks: 20 },
  agency: { plan: "agency", posts: 300, replyClicks: 60 },
};

export async function POST(request: Request) {
  const body = await request.text();
  const signature = request.headers.get("x-paystack-signature") ?? "";

  if (!verifyPaystackSignature(body, signature)) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
  }

  const event = JSON.parse(body);

  // Pay-as-you-go credit top-up: add purchased posts & reply clicks onto the user's existing balance
  if (event.event === "charge.success") {
    const data = event.data;
    const userId = data.metadata?.user_id;
    const planKey = data.metadata?.plan_key;

    if (userId && planKey && PLAN_MAP[planKey]) {
      const { plan, posts, replyClicks } = PLAN_MAP[planKey];
      try {
        await query(
          `UPDATE public.users
           SET
             plan = $1,
             monthly_post_quota = COALESCE(monthly_post_quota, 0) + $2,
             reply_clicks_quota = COALESCE(reply_clicks_quota, 3) + $3,
             paystack_customer_code = COALESCE($4, paystack_customer_code)
           WHERE id = $5`,
          [plan, posts, replyClicks, data.customer?.customer_code ?? null, userId]
        );
      } catch (err: any) {
        if (String(err?.message || "").includes("reply_clicks_quota")) {
          await query("ALTER TABLE public.users ADD COLUMN IF NOT EXISTS reply_clicks_quota int not null default 3");
          await query("ALTER TABLE public.users ADD COLUMN IF NOT EXISTS reply_clicks_used_this_cycle int not null default 0");
          await query(
            `UPDATE public.users
             SET
               plan = $1,
               monthly_post_quota = COALESCE(monthly_post_quota, 0) + $2,
               reply_clicks_quota = COALESCE(reply_clicks_quota, 3) + $3,
               paystack_customer_code = COALESCE($4, paystack_customer_code)
             WHERE id = $5`,
            [plan, posts, replyClicks, data.customer?.customer_code ?? null, userId]
          );
        } else {
          throw err;
        }
      }
    }
  }

  return NextResponse.json({ received: true });
}
