"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { LIS_GOLDEN_RULES } from "@/lib/lisEngine";

// ============================================================
// Shared teaching components (mirrors the SMC manual)
// ============================================================
function Section({ id, title, emoji, children, accent = "rose" }) {
  const accentMap = {
    rose: "border-rose-800 text-rose-300",
    blue: "border-blue-800 text-blue-300",
    purple: "border-purple-800 text-purple-300",
    emerald: "border-emerald-800 text-emerald-300",
    orange: "border-orange-800 text-orange-300",
    cyan: "border-cyan-800 text-cyan-300",
    yellow: "border-yellow-800 text-yellow-300",
    red: "border-red-800 text-red-300",
    gray: "border-gray-800 text-gray-300",
  };
  const cls = accentMap[accent] || accentMap.rose;

  return (
    <section id={id} className="scroll-mt-20">
      <div className={`border-l-4 pl-4 py-1 ${cls.split(" ")[0]}`}>
        <h2 className={`text-lg font-bold ${cls.split(" ")[1]}`}>
          {emoji} {title}
        </h2>
      </div>
      <div className="mt-3 space-y-3 text-sm text-gray-300 leading-relaxed">{children}</div>
    </section>
  );
}

function SubSection({ title, children }) {
  return (
    <div className="mt-4">
      <h3 className="text-sm font-bold text-white mb-2">{title}</h3>
      <div className="space-y-2 text-sm text-gray-300">{children}</div>
    </div>
  );
}

function TermCard({ term, definition, identify, example, accent = "rose" }) {
  const [open, setOpen] = useState(false);
  const accentMap = {
    rose: "border-rose-800 bg-rose-950/20",
    blue: "border-blue-800 bg-blue-950/20",
    emerald: "border-emerald-800 bg-emerald-950/20",
    purple: "border-purple-800 bg-purple-950/20",
    orange: "border-orange-800 bg-orange-950/20",
    cyan: "border-cyan-800 bg-cyan-950/20",
    yellow: "border-yellow-800 bg-yellow-950/20",
    red: "border-red-800 bg-red-950/20",
  };
  const cls = accentMap[accent] || accentMap.rose;

  return (
    <div className={`p-3 rounded-lg border ${cls}`}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="w-full text-left flex items-start justify-between gap-2">
        <p className="text-sm font-bold text-white">{term}</p>
        <span className="text-gray-400 text-xs">{open ? "−" : "+"}</span>
      </button>
      {open && (
        <div className="mt-2 space-y-2 text-xs text-gray-300">
          <div>
            <p className="text-gray-500 uppercase tracking-wider font-semibold text-[10px]">Definition</p>
            <p className="mt-0.5">{definition}</p>
          </div>
          {identify && (
            <div>
              <p className="text-gray-500 uppercase tracking-wider font-semibold text-[10px]">How to identify it</p>
              <p className="mt-0.5">{identify}</p>
            </div>
          )}
          {example && (
            <div className="p-2 rounded bg-black/40 border border-gray-800">
              <p className="text-gray-500 uppercase tracking-wider font-semibold text-[10px]">Example</p>
              <p className="mt-0.5 italic text-gray-400">{example}</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function Rule({ children, tone = "gray" }) {
  const toneMap = {
    gray: "border-gray-700 bg-gray-900/40",
    green: "border-green-700 bg-green-950/20 text-green-200",
    red: "border-red-700 bg-red-950/20 text-red-200",
    yellow: "border-yellow-700 bg-yellow-950/20 text-yellow-200",
    blue: "border-blue-700 bg-blue-950/20 text-blue-200",
    purple: "border-purple-700 bg-purple-950/20 text-purple-200",
    rose: "border-rose-700 bg-rose-950/20 text-rose-200",
  };
  return (
    <div className={`p-3 rounded-lg border ${toneMap[tone]}`}>
      <p className="text-xs">{children}</p>
    </div>
  );
}

function Checklist({ title, items }) {
  return (
    <div className="p-3 rounded-lg border border-gray-800 bg-gray-900/40 space-y-2">
      <p className="text-xs font-bold text-white uppercase tracking-wider">{title}</p>
      <ul className="space-y-1">
        {items.map((item, i) => (
          <li key={i} className="text-xs text-gray-300 flex items-start gap-2">
            <span className="text-gray-500">☐</span>
            <span>{item}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

// ============================================================
// Main LIS Manual Page
// ============================================================
export default function LisManualPage() {
  const router = useRouter();

  return (
    <main className="min-h-screen p-4 md:p-6 bg-black text-white">
      <div className="max-w-3xl mx-auto space-y-8">
        {/* Header */}
        <div>
          <button type="button" onClick={() => router.push("/lis")} className="text-xs text-rose-300 hover:text-rose-200 mb-2">
            ← Back to LIS System
          </button>
          <h1 className="text-3xl font-bold">👑 L.I.S. System Manual</h1>
          <p className="text-gray-400 text-sm mt-1">The Liquidity &amp; Inducement System</p>
          <p className="text-gray-500 text-xs mt-2">
            A mechanical, rules-based system built on the two pillars of the market: Liquidity and Inducement.
          </p>
        </div>

        {/* Table of Contents */}
        <div className="p-4 rounded-lg bg-gray-900 border border-gray-800 space-y-2">
          <p className="text-xs font-bold text-rose-300 uppercase tracking-wider">Contents</p>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-1 text-xs">
            {[
              { id: "philosophy", label: "1. The Core Philosophy" },
              { id: "map", label: "2. The Map (Pre-Market)" },
              { id: "time", label: "3. The Kill Zones" },
              { id: "trap", label: "4. The Trap (Sweep + IDM)" },
              { id: "confirmation", label: "5. The Confirmation (MSS + FVG)" },
              { id: "execution", label: "6. The Execution (Sniper)" },
              { id: "risk", label: "7. Risk & Management" },
              { id: "visual", label: "8. The Visual (Bearish)" },
              { id: "glossary", label: "9. Glossary" },
              { id: "checklist", label: "10. The Checklist" },
              { id: "rules", label: "11. The 5 Golden Rules ⭐" },
            ].map((t) => (
              <a key={t.id} href={`#${t.id}`} className="text-rose-300 hover:text-rose-200 py-0.5">
                {t.label}
              </a>
            ))}
          </div>
        </div>

        {/* 1. Philosophy */}
        <Section id="philosophy" title="The Core Philosophy" emoji="🧭" accent="rose">
          <Rule tone="rose">
            <strong>"Liquidity is the destination. Inducement is the trap used to get there. We do not trade the trap. We wait for the trap to be sprung, and we ride the delivery to the liquidity."</strong>
          </Rule>
          <p>
            Every move has two parts: a <strong>destination</strong> (the liquidity the market is being delivered to) and a <strong>trap</strong> (the inducement that convinces retail traders to be on the wrong side). This system ignores everything else.
          </p>
          <p>
            It is mechanical. You do not guess. You follow the sequence: Map → Time → Trap → Confirm → Trigger → Deliver. If any link in the chain is missing, you do not trade.
          </p>
        </Section>

        {/* 2. The Map */}
        <Section id="map" title="The Map (Pre-Market Routine)" emoji="🗺️" accent="blue">
          <p>Before the session opens, you map the battlefield.</p>
          <div className="space-y-2 mt-2">
            {[
              { n: 1, title: "Identify the HTF Bias (1H / 4H)", detail: "HH/HL = Bullish. LH/LL = Bearish. Trade ONLY in the direction of the HTF bias." },
              { n: 2, title: "Mark the Dealing Range", detail: "Mark the most recent significant Swing High and Swing Low. Draw the 50% CE (Equilibrium). Label Premium (above) and Discount (below)." },
              { n: 3, title: "Identify the Liquidity (The Target)", detail: "Find the nearest major pool of External Range Liquidity (ERL) — an old high (BSL) or old low (SSL). This is your Draw on Liquidity (DOL)." },
            ].map((s) => (
              <div key={s.n} className="flex gap-3 p-2 rounded bg-black/40 border border-gray-800">
                <span className="flex-shrink-0 w-6 h-6 rounded-full bg-blue-900/60 text-blue-200 text-xs font-bold flex items-center justify-center">{s.n}</span>
                <div>
                  <p className="text-xs font-bold text-white">{s.title}</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">{s.detail}</p>
                </div>
              </div>
            ))}
          </div>
        </Section>

        {/* 3. Time */}
        <Section id="time" title="The Kill Zones" emoji="⏱️" accent="orange">
          <p>The same setup is not equally reliable at all hours. You only execute inside a Kill Zone.</p>
          <div className="grid grid-cols-2 gap-2 mt-2">
            <div className="p-3 border border-orange-700 bg-orange-950/20 rounded">
              <p className="text-xs font-bold text-orange-300">London KZ</p>
              <p className="text-[10px] text-gray-400 mt-1">2–5 AM EST. Manipulation / Judas Swing.</p>
            </div>
            <div className="p-3 border border-blue-700 bg-blue-950/20 rounded">
              <p className="text-xs font-bold text-blue-300">NY AM KZ</p>
              <p className="text-[10px] text-gray-400 mt-1">7–10 AM EST. Distribution. Heaviest volume.</p>
            </div>
          </div>
          <Rule tone="yellow">Outside these windows, you do not touch the charts (Golden Rule 5).</Rule>
        </Section>

        {/* 4. The Trap */}
        <Section id="trap" title="The Trap (Sweep + Inducement)" emoji="🎣" accent="purple">
          <SubSection title="1. The Sweep">
            <p>Price pushes into your ERL (the old high or low) and <strong>sweeps it</strong>. Retail traders buy the breakout or sell the breakdown. That is the trap being set.</p>
          </SubSection>
          <SubSection title="2. The Inducement (IDM)">
            <p>After the sweep, price pulls back and creates a small structural swing high (RIDM) or swing low (SIDM).</p>
          </SubSection>
          <Rule tone="red">
            <strong>The Rule:</strong> For a SELL, the RIDM <strong>must</strong> be in the Premium zone. For a BUY, the SIDM <strong>must</strong> be in the Discount zone. If it forms in the wrong zone, <strong>abort the trade.</strong>
          </Rule>
        </Section>

        {/* 5. Confirmation */}
        <Section id="confirmation" title="The Confirmation (MSS + FVG)" emoji="⚡" accent="emerald">
          <div className="space-y-2 mt-2">
            {[
              { n: 1, title: "The MSS (Market Structure Shift)", detail: "Price aggressively breaks the Inducement with a massive displacement candle." },
              { n: 2, title: "The Footprint (FVG)", detail: "Did the MSS candle leave a Fair Value Gap? The FVG is the footprint of institutional aggression." },
            ].map((s) => (
              <div key={s.n} className="flex gap-3 p-2 rounded bg-black/40 border border-gray-800">
                <span className="flex-shrink-0 w-6 h-6 rounded-full bg-emerald-900/60 text-emerald-200 text-xs font-bold flex items-center justify-center">{s.n}</span>
                <div>
                  <p className="text-xs font-bold text-white">{s.title}</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">{s.detail}</p>
                </div>
              </div>
            ))}
          </div>
          <Rule tone="red">If there is no FVG, there is no trade (Golden Rule 3).</Rule>
        </Section>

        {/* 6. Execution */}
        <Section id="execution" title="The Execution (The Sniper)" emoji="🎯" accent="rose">
          <div className="space-y-2 mt-2">
            {[
              { n: 1, title: "The POI", detail: "Mark the FVG left by the MSS." },
              { n: 2, title: "The Wait", detail: "Wait for price to pull back INTO the FVG. Never front-run it." },
              { n: 3, title: "The Trigger", detail: "Drop to the 1M / 5M chart. Wait for a Rejection Block (a long wick) or a micro-CHoCH inside the FVG." },
              { n: 4, title: "The Entry", detail: "Enter the trade. Do not front-run it." },
            ].map((s) => (
              <div key={s.n} className="flex gap-3 p-2 rounded bg-black/40 border border-gray-800">
                <span className="flex-shrink-0 w-6 h-6 rounded-full bg-rose-900/60 text-rose-200 text-xs font-bold flex items-center justify-center">{s.n}</span>
                <div>
                  <p className="text-xs font-bold text-white">{s.title}</p>
                  <p className="text-[11px] text-gray-400 mt-0.5">{s.detail}</p>
                </div>
              </div>
            ))}
          </div>
          <Rule tone="red">You never enter at the break. You wait for the pullback into the FVG (Golden Rule 4).</Rule>
        </Section>

        {/* 7. Risk */}
        <Section id="risk" title="Risk & Management (The Delivery)" emoji="🛡️" accent="cyan">
          <div className="space-y-2 mt-2">
            <Rule tone="red"><strong>Stop Loss:</strong> Just above the high of the Inducement (or the sweep wick). If price breaks that level, the trap has failed.</Rule>
            <Rule tone="yellow"><strong>Target 1 (Partial):</strong> The nearest Internal Range Liquidity (IRL) or the 50% CE. Take 50% profit and move the Stop Loss to break-even.</Rule>
            <Rule tone="green"><strong>Target 2 (Final):</strong> The opposite side of the Dealing Range — the Draw on Liquidity (DOL).</Rule>
          </div>
          <SubSection title="Position Sizing">
            <p>Risk a fixed, small percentage (1%) of your account per trade. Let the account size — read from your profile — set the lot size automatically.</p>
          </SubSection>
        </Section>

        {/* 8. Visual */}
        <Section id="visual" title="The Visual (Bearish Setup)" emoji="📐" accent="purple">
          <pre className="p-3 rounded-lg bg-black border border-gray-800 text-[11px] leading-relaxed text-gray-300 overflow-x-auto">{`  [ 4H / 1H Range High (ERL) ] ◄── (1) The Sweep (Trap).
        │
        ▼ (Drop to 15M)
  [ Inducement (RIDM) ] ◄── (2) The Bait (in Premium).
        │
        ▼ (The Break)
  [ MSS + FVG ] ◄── (3) The Confirmation. (4) The Entry Zone.
        │
        ▼ (Drop to 1M)
  [ 1M Rejection Block ] ◄── (5) The Trigger. YOU ENTER SHORT.
        │
        ▼
  [ Range Low (SSL) ] ◄── (6) The Target (DOL).`}</pre>
        </Section>

        {/* 9. Glossary */}
        <Section id="glossary" title="Glossary" emoji="📚" accent="cyan">
          <p className="text-xs text-gray-400">Tap any term to expand.</p>
          <SubSection title="Liquidity">
            <TermCard term="ERL (External Range Liquidity)" definition="The liquidity resting beyond the extremes of the dealing range — the old highs and old lows." accent="blue" />
            <TermCard term="IRL (Internal Range Liquidity)" definition="The liquidity INSIDE the range — imbalance and inefficiencies. A logical partial-profit level." accent="cyan" />
            <TermCard term="DOL (Draw on Liquidity)" definition="The most probable destination of price — the nearest pool of resting liquidity it is being delivered to." accent="orange" />
            <TermCard term="BSL / SSL" definition="Buy-Side Liquidity (above highs) and Sell-Side Liquidity (below lows)." accent="orange" />
          </SubSection>
          <SubSection title="Inducement & Structure">
            <TermCard term="Inducement (IDM)" definition="The trap — a small structural pullback engineered to bait retail traders before the real move." accent="purple" />
            <TermCard term="RIDM / SIDM" definition="RIDM = the inducement high (bait for shorts). SIDM = the inducement low (bait for longs)." accent="purple" />
            <TermCard term="MSS (Market Structure Shift)" definition="An aggressive break of structure with displacement that confirms the shift." accent="emerald" />
            <TermCard term="Displacement" definition="A large, one-sided candle showing institutional aggression. Leaves an FVG in its wake." accent="emerald" />
            <TermCard term="FVG (Fair Value Gap)" definition="A 3-candle imbalance left by displacement. The footprint of institutional aggression." accent="blue" />
          </SubSection>
          <SubSection title="Execution">
            <TermCard term="POI (Point of Interest)" definition="The FVG left by the MSS — the zone where you wait for price to return." accent="rose" />
            <TermCard term="Rejection Block" definition="A candle with a long wick rejecting price — an LTF entry trigger inside the POI." accent="rose" />
            <TermCard term="micro-CHoCH" definition="A small change of character on the 1M / 5M chart — the final LTF trigger." accent="rose" />
            <TermCard term="Judas Swing" definition="The manipulation phase at the London Kill Zone — a false move that sweeps one side before the true delivery." accent="orange" />
          </SubSection>
        </Section>

        {/* 10. Checklist */}
        <Section id="checklist" title="The Checklist" emoji="✅" accent="yellow">
          <Checklist
            title="The Map"
            items={[
              "HTF bias identified (1H / 4H)",
              "Dealing range marked (High / Low + 50% CE)",
              "Premium / Discount labelled",
              "ERL target (DOL) identified",
            ]}
          />
          <Checklist
            title="The Trap"
            items={[
              "Inside a Kill Zone (London / NY AM)",
              "ERL swept (the trap is sprung)",
              "Inducement (IDM) formed after the sweep",
              "IDM is in the correct zone (Premium for sells, Discount for buys)",
            ]}
          />
          <Checklist
            title="The Confirmation & Execution"
            items={[
              "MSS confirmed on displacement",
              "MSS left an FVG",
              "POI (FVG) marked",
              "Price pulled back INTO the FVG — no front-running",
              "LTF trigger fired (Rejection Block / micro-CHoCH)",
            ]}
          />
          <Checklist
            title="Risk & Management"
            items={[
              "Stop just beyond the IDM / sweep wick",
              "TP1 = 50% CE — take 50%, move SL to break-even",
              "TP2 = DOL (opposite side of the range)",
              "Risk 1% — position sized from your profile",
            ]}
          />
        </Section>

        {/* 11. Golden Rules */}
        <Section id="rules" title="The 5 Golden Rules" emoji="🏆" accent="emerald">
          <div className="space-y-2">
            {LIS_GOLDEN_RULES.map((r, i) => (
              <Rule key={i} tone="green">
                {i + 1}. {r}
              </Rule>
            ))}
          </div>
          <p className="text-xs text-gray-400 pt-2">Read these before every trade. The system is built entirely on the two pillars: Liquidity and Inducement.</p>
        </Section>

        {/* Footer */}
        <div className="p-4 rounded-lg border border-rose-800 bg-rose-950/20 space-y-2">
          <p className="text-sm font-bold text-rose-200">🎯 You are ready.</p>
          <p className="text-xs text-gray-300">
            Keep this document open. Follow the sequence mechanically. The edge reveals itself over a large sample.
          </p>
          <button type="button" onClick={() => router.push("/lis")} className="mt-2 w-full py-3 rounded-lg bg-rose-700 hover:bg-rose-600 font-bold text-sm">
            ← Go to LIS Setup
          </button>
        </div>
      </div>
    </main>
  );
}
