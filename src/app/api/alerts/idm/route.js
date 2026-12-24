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
  const {
    event,       // "formed" | "swept"
    pair,
    symbol,
    feed,
    timeframe,
    type,        // "RIDM" | "SIDM"
    level,
    zone,
    twin,
    doubleFlip,
    twinLevel,
  } = body;

  const { data: profile } = await supabase
    .from("profiles")
    .select("telegram_bot_token, telegram_chat_id")
    .eq("id", user.id)
    .single();

  if (!profile?.telegram_bot_token || !profile?.telegram_chat_id) {
    return NextResponse.json({ error: "Telegram not configured" }, { status: 400 });
  }

  const emoji = type === "RIDM" ? "🔻" : "🔼";
  const tag = twin ? " (TWIN)" : doubleFlip ? " (DOUBLE-FLIP)" : "";

  let message = "";
  if (event === "swept") {
    message += `⚡ IDM SWEPT — CONFIRMED${tag}\n\n`;
    message += `${emoji} ${type} · ${pair || symbol}\n`;
    message += `💰 Level: ${level}\n`;
    message += `📊 Zone: ${zone}\n`;
    if (timeframe) message += `⏱ TF: ${timeframe}\n`;
    if (feed) message += `🔌 Feed: ${feed}\n`;
    message += `\n✅ Sweep confirmed (close back inside).`;
    message += `\n👀 Watch for MSS + FVG.`;
  } else {
    message += `🎯 NEW IDM FORMED${tag}\n\n`;
    message += `${emoji} ${type} · ${pair || symbol}\n`;
    if (symbol) message += `📈 Symbol: ${symbol}\n`;
    if (feed) message += `🔌 Feed: ${feed}\n`;
    if (timeframe) message += `⏱ TF: ${timeframe}\n`;
    message += `💰 Level: ${level}\n`;
    message += `📊 Zone: ${zone}\n`;
    if (twin && twinLevel) message += `👯 Twin level ≈ ${twinLevel}\n`;
    message += `\n⏳ Waiting for sweep (close back inside).`;
  }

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