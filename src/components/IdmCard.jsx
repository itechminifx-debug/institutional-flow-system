"use client";

import { formatPrice } from "@/lib/formatNumbers";

export default function IdmCard({ result }) {
  if (!result) return (
    <div className="p-6 text-center text-gray-500 text-sm border-2 border-dashed border-gray-800 rounded-lg">
      Enter 4H High, Low, and IDM level to calculate.
    </div>
  );

  const isShort = result.direction === "short";
  const dirColor = isShort ? "text-red-400 border-red-800 bg-red-950/30" : "text-green-400 border-green-800 bg-green-950/30";

  return (
    <div className={`p-4 rounded-lg border-2 space-y-4 ${dirColor}`}>
      <div className="flex items-center justify-between">
        <div>
          <p className="text-xs text-gray-400 uppercase tracking-wider font-bold">Auto-Calculated Setup</p>
          <p className={`text-xl font-bold uppercase ${isShort ? "text-red-400" : "text-green-400"}`}>
            {isShort ? "🔴 Short (Sell)" : "🟢 Long (Buy)"}
          </p>
        </div>
        <div className="text-right">
          <p className="text-xs text-gray-400">Risk : Reward</p>
          <p className={`text-lg font-bold ${result.rr >= 2 ? "text-green-300" : "text-yellow-300"}`}>
            1:{result.rr ? result.rr.toFixed(2) : "—"}
          </p>
        </div>
      </div>

      <div className="grid grid-cols-3 gap-3 pt-3 border-t border-gray-800/50">
        <div className="p-2 rounded bg-black/40 border border-gray-800">
          <p className="text-[10px] text-gray-500 uppercase font-bold mb-1">Entry</p>
          <p className="font-bold tabular-nums text-yellow-400">{formatPrice(result.entry)}</p>
        </div>
        <div className="p-2 rounded bg-black/40 border border-gray-800">
          <p className="text-[10px] text-gray-500 uppercase font-bold mb-1">Stop Loss</p>
          <p className="font-bold tabular-nums text-red-400">{formatPrice(result.stopLoss)}</p>
        </div>
        <div className="p-2 rounded bg-black/40 border border-gray-800">
          <p className="text-[10px] text-gray-500 uppercase font-bold mb-1">Target (DOL)</p>
          <p className="font-bold tabular-nums text-green-400">{formatPrice(result.takeProfit)}</p>
        </div>
      </div>

      {!result.isValid && (
        <p className="text-xs text-yellow-500 bg-yellow-950/30 p-2 rounded border border-yellow-800/50">
          ⚠️ R:R is less than 1.5. Setup may not be mathematically viable.
        </p>
      )}
    </div>
  );
}