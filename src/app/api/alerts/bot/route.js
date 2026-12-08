import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabaseServer";

export async function POST(request) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const body = await request.json();
  const { pair, symbol, feed, timeframe, direction, entry, sl, tp1, tp2, rr, system } = body;
  const title = String(system || "LIQUIDITY & INDUCEMENT").toUpperCase();

  const { data: profile } = await supabase
    .from("profiles")
    .select("telegram_bot_token, telegram_chat_id")
    .eq("id", user.id)
    .single();

  if (!profile?.telegram_bot_token || !profile?.telegram_chat_id) {
    return NextResponse.json({ error: "Telegram not configured" }, { status: 400 });
  }

  const dirLabel = direction === "BUY" ? "BUY" : "SELL";
  const arrow = dirLabel === "BUY" ? "⬆️" : "⬇️";
  const fmt = (v) => (typeof v === "number" ? v.toFixed(2) : v ?? "—");

  let message = `🤖 ${title} SIGNAL\n\n`;
  message += `${arrow} ${dirLabel} · ${pair || symbol}\n`;
  if (symbol) message += `📈 Symbol: ${symbol}\n`;
  if (feed) message += `🔌 Feed: ${feed}\n`;
  if (timeframe) message += `⏱ TF: ${timeframe}\n`;
  message += `\n🎯 Entry: ${fmt(entry)}\n`;
  message += `🛑 Stop:  ${fmt(sl)}\n`;
  message += `💰 TP1:   ${tp1 != null ? fmt(tp1) : "—"}\n`;
  message += `🏁 TP2:   ${tp2 != null ? fmt(tp2) : "—"}\n`;
  if (rr != null) message += `📊 R:R:   1:${rr}\n`;
  message += `\n✅ All stages confirmed.`;

  const url = `https://api.telegram.org/bot${profile.telegram_bot_token}/sendMessage`;

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: profile.telegram_chat_id,
        text: message,
        disable_web_page_preview: true,
      }),
    });

    const data = await res.json();
    return NextResponse.json({ ok: data.ok, telegram: data });
  } catch (error) {
    return NextResponse.json({ ok: false, error: error.message }, { status: 500 });
  }
}
