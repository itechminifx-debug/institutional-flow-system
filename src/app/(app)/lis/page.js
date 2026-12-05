"use client";

import { useState, useEffect, useMemo, Suspense } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabaseClient";
import {
  LIS_SESSIONS,
  LIS_BIAS,
  LIS_SWEEP_TYPES,
  LIS_IDM_TYPES,
  LIS_TRIGGERS,
  LIS_TIMEFRAMES,
  evaluateLis,
} from "@/lib/lisEngine";
import PairPicker from "@/components/PairPicker";
import LisCard from "@/components/LisCard";
import ScreenshotUploader from "@/components/ScreenshotUploader";
import ScreenshotGallery from "@/components/ScreenshotGallery";

function LisPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const supabase = createClient();

  const editId = searchParams?.get("edit") || null;
  const isEdit = !!editId;

  const [form, setForm] = useState({
    pair: "Volatility 80",
    timeframe: "M15",

    // Step 1: The Map
    htfBias: "bearish",
    rangeHigh: "",
    rangeLow: "",
    currentPrice: "",
    dolPrice: "",
    dolLiquidityType: "ssl",

    // Step 2: Time
    session: "london",

    // Step 3: The Trap
    erlSwept: false,
    sweepType: "bsl",
    sweepLevel: "",
    idmFormed: false,
    idmType: "ridm",
    idmLevel: "",

    // Step 4: Confirmation
    mssConfirmed: false,
    fvgLeft: false,

    // Step 5: The Trigger
    poiHigh: "",
    poiLow: "",
    priceReturnedToPoi: false,
    ltfTrigger: "rejection_block",

    notes: "",
  });

  const [accountSize, setAccountSize] = useState(0);
  const [riskPercent, setRiskPercent] = useState(1);
  const [userId, setUserId] = useState(null);
  const [screenshots, setScreenshots] = useState([]);

  const [saving, setSaving] = useState(false);
  const [savingDraft, setSavingDraft] = useState(false);
  const [saved, setSaved] = useState(false);
  const [draftSavedAt, setDraftSavedAt] = useState(null);
  const [error, setError] = useState("");
  const [loadingEdit, setLoadingEdit] = useState(false);
  const [existingSetupId, setExistingSetupId] = useState(null);

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) return;
      setUserId(user.id);

      const { data: prof } = await supabase.from("profiles").select("account_size, risk_percent").eq("id", user.id).single();
      if (prof) {
        setAccountSize(prof.account_size || 0);
        setRiskPercent(prof.risk_percent || 1);
      }

      if (!isEdit) return;

      setLoadingEdit(true);
      const { data: setupData, error: setupErr } = await supabase.from("lis_setups").select("*").eq("id", editId).maybeSingle();

      if (setupErr || !setupData) {
        setError(setupErr?.message || "LIS setup not found.");
        setLoadingEdit(false);
        return;
      }

      const { data: shotsData } = await supabase.from("lis_screenshots").select("*").eq("setup_id", setupData.id).order("created_at");
      setScreenshots(shotsData || []);

      setForm({
        pair: setupData.pair || "Volatility 80",
        timeframe: setupData.timeframe || "M15",
        htfBias: setupData.htf_bias || "bearish",
        rangeHigh: setupData.dealing_range_high?.toString() || "",
        rangeLow: setupData.dealing_range_low?.toString() || "",
        currentPrice: setupData.current_price?.toString() || "",
        dolPrice: setupData.dol_price?.toString() || "",
        dolLiquidityType: setupData.dol_liquidity_type || "ssl",
        session: setupData.session || "london",
        erlSwept: setupData.erl_swept || false,
        sweepType: setupData.sweep_type || "bsl",
        sweepLevel: setupData.sweep_level?.toString() || "",
        idmFormed: setupData.idm_formed || false,
        idmType: setupData.idm_type || "ridm",
        idmLevel: setupData.idm_level?.toString() || "",
        mssConfirmed: setupData.mss_confirmed || false,
        fvgLeft: setupData.fvg_left || false,
        poiHigh: setupData.poi_high?.toString() || "",
        poiLow: setupData.poi_low?.toString() || "",
        priceReturnedToPoi: setupData.price_returned_to_poi || false,
        ltfTrigger: setupData.ltf_trigger || "rejection_block",
        notes: setupData.notes || "",
      });

      setExistingSetupId(setupData.id);
      setLoadingEdit(false);
    }
    load();
  }, [editId, isEdit, supabase]);

  function update(field, value) {
    setForm((f) => ({ ...f, [field]: value }));
  }

  function toggle(field) {
    setForm((f) => ({ ...f, [field]: !f[field] }));
  }

  const evaluation = useMemo(() => {
    return evaluateLis({
      htfBias: form.htfBias,
      session: form.session,
      rangeHigh: form.rangeHigh,
      rangeLow: form.rangeLow,
      currentPrice: form.currentPrice,
      dolPrice: form.dolPrice,
      dolLiquidityType: form.dolLiquidityType,
      erlSwept: form.erlSwept,
      sweepType: form.sweepType,
      sweepLevel: form.sweepLevel,
      idmFormed: form.idmFormed,
      idmType: form.idmType,
      idmLevel: form.idmLevel,
      mssConfirmed: form.mssConfirmed,
      fvgLeft: form.fvgLeft,
      poiHigh: form.poiHigh,
      poiLow: form.poiLow,
      priceReturnedToPoi: form.priceReturnedToPoi,
      ltfTrigger: form.ltfTrigger,
      accountSize,
      riskPercent,
    });
  }, [form, accountSize, riskPercent]);

  async function saveLis({ isDraft }) {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) { setError("Not authenticated."); return null; }

    const trade = evaluation.trade;
    const zoneGate = evaluation.trap.gates.find((g) => g.key === "idm_zone");

    const payload = {
      user_id: user.id,
      pair: form.pair,
      timeframe: form.timeframe,
      status: isDraft ? "draft" : "complete",
      htf_bias: form.htfBias,
      dealing_range_high: form.rangeHigh ? parseFloat(form.rangeHigh) : null,
      dealing_range_low: form.rangeLow ? parseFloat(form.rangeLow) : null,
      current_price: form.currentPrice ? parseFloat(form.currentPrice) : null,
      ce: evaluation.ce ?? null,
      dol_price: form.dolPrice ? parseFloat(form.dolPrice) : null,
      dol_liquidity_type: form.dolLiquidityType,
      session: form.session,
      erl_swept: form.erlSwept,
      sweep_type: form.sweepType,
      sweep_level: form.sweepLevel ? parseFloat(form.sweepLevel) : null,
      idm_formed: form.idmFormed,
      idm_type: form.idmType,
      idm_level: form.idmLevel ? parseFloat(form.idmLevel) : null,
      idm_zone: zoneGate?.pass ? (form.htfBias === "bearish" ? "premium" : "discount") : "wrong",
      mss_confirmed: form.mssConfirmed,
      fvg_left: form.fvgLeft,
      poi_high: form.poiHigh ? parseFloat(form.poiHigh) : null,
      poi_low: form.poiLow ? parseFloat(form.poiLow) : null,
      price_returned_to_poi: form.priceReturnedToPoi,
      ltf_trigger: form.ltfTrigger,
      entry: trade && !trade.invalid ? trade.entry : null,
      sl: trade && !trade.invalid ? trade.sl : null,
      tp1: trade && !trade.invalid ? trade.tp1 : null,
      tp2: trade && !trade.invalid ? trade.tp2 : null,
      rr: trade && !trade.invalid ? trade.rr : null,
      rr1: trade && !trade.invalid ? trade.rr1 : null,
      notes: form.notes,
    };

    let setupRow;
    if (isEdit && existingSetupId) {
      const { data, error: updErr } = await supabase.from("lis_setups").update(payload).eq("id", existingSetupId).select().single();
      if (updErr) { setError(updErr.message); return null; }
      setupRow = data;
    } else {
      const { data, error: insErr } = await supabase.from("lis_setups").insert(payload).select().single();
      if (insErr) { setError(insErr.message); return null; }
      setupRow = data;
      setExistingSetupId(data.id);
    }

    return setupRow;
  }

  async function handleSaveDraft() {
    setSavingDraft(true); setError("");
    const row = await saveLis({ isDraft: true });
    setSavingDraft(false);
    if (!row) return;
    setDraftSavedAt(new Date());
    setSaved(false);
  }

  async function handleSaveFinal() {
    if (!evaluation.preEntryReady) { setError("All 5 steps must pass before saving as final."); return; }
    setSaving(true); setError("");
    const row = await saveLis({ isDraft: false });
    setSaving(false);
    if (!row) return;
    setDraftSavedAt(null);
    setSaved(true);
    setTimeout(() => router.push(`/lis/${row.id}`), 800);
  }

  async function ensureSetupSaved() {
    if (existingSetupId) return existingSetupId;
    const row = await saveLis({ isDraft: true });
    if (!row) throw new Error("Failed to save draft.");
    setDraftSavedAt(new Date());
    return row.id;
  }

  if (loadingEdit && isEdit) return <div className="p-6 text-gray-400">Loading LIS setup...</div>;

  const canSaveFinal = evaluation.preEntryReady;

  return (
    <main className="min-h-screen p-4 md:p-6 bg-black text-white">
      <div className="max-w-3xl mx-auto space-y-5">
        <div>
          <h1 className="text-2xl font-bold">{isEdit ? "Edit LIS Setup" : "👑 L.I.S. — Liquidity & Inducement"}</h1>
          <p className="text-gray-400 text-sm">Map → Time → Trap → Confirm → Trigger → Deliver</p>
        </div>

        {/* Context */}
        <div className="p-4 rounded-lg bg-gray-900 border border-gray-800 space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <PairPicker value={form.pair} onChange={(p) => update("pair", p)} label="Pair" />
            <div>
              <label className="block text-xs mb-1 text-gray-400">Execution Timeframe</label>
              <select value={form.timeframe} onChange={(e) => update("timeframe", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
                {LIS_TIMEFRAMES.map((tf) => <option key={tf} value={tf}>{tf}</option>)}
              </select>
            </div>
          </div>
        </div>

        {/* STEP 1: THE MAP */}
        <div className="p-4 rounded-lg bg-gray-900 border border-blue-800/60 space-y-3">
          <h2 className="text-sm font-semibold text-blue-300">🗺️ Step 1 — The Map (pre-market)</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs mb-1 text-gray-400">HTF Bias (1H / 4H)</label>
              <select value={form.htfBias} onChange={(e) => update("htfBias", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
                {LIS_BIAS.map((b) => <option key={b.key} value={b.key}>{b.emoji} {b.label}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-xs mb-1 text-gray-400">Session / Kill Zone</label>
              <select value={form.session} onChange={(e) => update("session", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
                {LIS_SESSIONS.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            </div>
          </div>
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs mb-1 text-gray-400">Range High</label>
              <input type="number" step="any" value={form.rangeHigh} onChange={(e) => update("rangeHigh", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm" />
            </div>
            <div>
              <label className="block text-xs mb-1 text-gray-400">Range Low</label>
              <input type="number" step="any" value={form.rangeLow} onChange={(e) => update("rangeLow", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm" />
            </div>
            <div>
              <label className="block text-xs mb-1 text-gray-400">Current Price</label>
              <input type="number" step="any" value={form.currentPrice} onChange={(e) => update("currentPrice", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3 pt-1 border-t border-blue-800/30">
            <div>
              <label className="block text-xs mb-1 text-gray-400">DOL Price (ERL target)</label>
              <input type="number" step="any" value={form.dolPrice} onChange={(e) => update("dolPrice", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm" />
            </div>
            <div>
              <label className="block text-xs mb-1 text-gray-400">ERL Type</label>
              <select value={form.dolLiquidityType} onChange={(e) => update("dolLiquidityType", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
                <option value="bsl">🔵 Buy-side liquidity (old high)</option>
                <option value="ssl">🟠 Sell-side liquidity (old low)</option>
              </select>
            </div>
          </div>
        </div>

        {/* STEP 3: THE TRAP */}
        <div className="p-4 rounded-lg bg-gray-900 border border-purple-800/60 space-y-3">
          <h2 className="text-sm font-semibold text-purple-300">🎣 Step 3 — The Trap (Sweep + Inducement)</h2>

          <button type="button" onClick={() => toggle("erlSwept")} className={`w-full text-left p-3 rounded-lg border transition ${form.erlSwept ? "bg-purple-900/40 border-purple-700" : "bg-black border-gray-800"}`}>
            <div className="flex items-center gap-3">
              <div className={`w-5 h-5 rounded border-2 flex items-center justify-center ${form.erlSwept ? "bg-purple-500 border-purple-500" : "border-gray-600"}`}>
                {form.erlSwept && <span className="text-black text-xs font-bold">✓</span>}
              </div>
              <p className={`text-sm font-medium ${form.erlSwept ? "text-purple-200" : "text-white"}`}>ERL Swept (the trap is sprung)</p>
            </div>
          </button>

          {form.erlSwept && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs mb-1 text-gray-400">Sweep Type</label>
                <select value={form.sweepType} onChange={(e) => update("sweepType", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
                  {LIS_SWEEP_TYPES.map((s) => <option key={s.key} value={s.key}>{s.emoji} {s.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs mb-1 text-gray-400">Sweep Level</label>
                <input type="number" step="any" value={form.sweepLevel} onChange={(e) => update("sweepLevel", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm" />
              </div>
            </div>
          )}

          <button type="button" onClick={() => toggle("idmFormed")} className={`w-full text-left p-3 rounded-lg border transition ${form.idmFormed ? "bg-purple-900/40 border-purple-700" : "bg-black border-gray-800"}`}>
            <div className="flex items-center gap-3">
              <div className={`w-5 h-5 rounded border-2 flex items-center justify-center ${form.idmFormed ? "bg-purple-500 border-purple-500" : "border-gray-600"}`}>
                {form.idmFormed && <span className="text-black text-xs font-bold">✓</span>}
              </div>
              <p className={`text-sm font-medium ${form.idmFormed ? "text-purple-200" : "text-white"}`}>Inducement (IDM) Formed</p>
            </div>
          </button>

          {form.idmFormed && (
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs mb-1 text-gray-400">IDM Type</label>
                <select value={form.idmType} onChange={(e) => update("idmType", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
                  {LIS_IDM_TYPES.map((t) => <option key={t.key} value={t.key}>{t.emoji} {t.label}</option>)}
                </select>
              </div>
              <div>
                <label className="block text-xs mb-1 text-gray-400">IDM Level</label>
                <input type="number" step="any" value={form.idmLevel} onChange={(e) => update("idmLevel", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm" />
              </div>
            </div>
          )}
        </div>

        {/* STEP 4: CONFIRMATION */}
        <div className="p-4 rounded-lg bg-gray-900 border border-emerald-800/60 space-y-3">
          <h2 className="text-sm font-semibold text-emerald-300">⚡ Step 4 — Confirmation (MSS + FVG)</h2>
          <div className="grid grid-cols-2 gap-3">
            <button type="button" onClick={() => toggle("mssConfirmed")} className={`text-left p-3 rounded-lg border transition ${form.mssConfirmed ? "bg-emerald-900/40 border-emerald-700" : "bg-black border-gray-800"}`}>
              <div className="flex items-center gap-3">
                <div className={`w-5 h-5 rounded border-2 flex items-center justify-center ${form.mssConfirmed ? "bg-emerald-500 border-emerald-500" : "border-gray-600"}`}>
                  {form.mssConfirmed && <span className="text-black text-xs font-bold">✓</span>}
                </div>
                <p className={`text-sm font-medium ${form.mssConfirmed ? "text-emerald-200" : "text-white"}`}>MSS Confirmed</p>
              </div>
            </button>
            <button type="button" onClick={() => toggle("fvgLeft")} className={`text-left p-3 rounded-lg border transition ${form.fvgLeft ? "bg-emerald-900/40 border-emerald-700" : "bg-black border-gray-800"}`}>
              <div className="flex items-center gap-3">
                <div className={`w-5 h-5 rounded border-2 flex items-center justify-center ${form.fvgLeft ? "bg-emerald-500 border-emerald-500" : "border-gray-600"}`}>
                  {form.fvgLeft && <span className="text-black text-xs font-bold">✓</span>}
                </div>
                <p className={`text-sm font-medium ${form.fvgLeft ? "text-emerald-200" : "text-white"}`}>FVG Left by MSS</p>
              </div>
            </button>
          </div>
        </div>

        {/* STEP 5: THE TRIGGER */}
        <div className="p-4 rounded-lg bg-gray-900 border border-rose-800/60 space-y-3">
          <h2 className="text-sm font-semibold text-rose-300">🎯 Step 5 — The Trigger (POI + LTF entry)</h2>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="block text-xs mb-1 text-gray-400">POI / FVG Low</label>
              <input type="number" step="any" value={form.poiLow} onChange={(e) => update("poiLow", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm" />
            </div>
            <div>
              <label className="block text-xs mb-1 text-gray-400">POI / FVG High</label>
              <input type="number" step="any" value={form.poiHigh} onChange={(e) => update("poiHigh", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm" />
            </div>
          </div>
          <button type="button" onClick={() => toggle("priceReturnedToPoi")} className={`w-full text-left p-3 rounded-lg border transition ${form.priceReturnedToPoi ? "bg-rose-900/40 border-rose-700" : "bg-black border-gray-800"}`}>
            <div className="flex items-center gap-3">
              <div className={`w-5 h-5 rounded border-2 flex items-center justify-center ${form.priceReturnedToPoi ? "bg-rose-500 border-rose-500" : "border-gray-600"}`}>
                {form.priceReturnedToPoi && <span className="text-black text-xs font-bold">✓</span>}
              </div>
              <p className={`text-sm font-medium ${form.priceReturnedToPoi ? "text-rose-200" : "text-white"}`}>Price Pulled Back into the FVG (no front-running)</p>
            </div>
          </button>
          <div>
            <label className="block text-xs mb-1 text-gray-400">LTF Trigger</label>
            <select value={form.ltfTrigger} onChange={(e) => update("ltfTrigger", e.target.value)} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 text-sm">
              {LIS_TRIGGERS.map((t) => <option key={t.key} value={t.key}>{t.emoji} {t.label}</option>)}
            </select>
          </div>
        </div>

        {evaluation && <LisCard data={evaluation} />}

        {/* Screenshots & Notes */}
        <div className="p-4 rounded-lg bg-gray-900 border border-gray-800 space-y-3">
          <ScreenshotUploader setupId={existingSetupId} userId={userId} screenshots={screenshots} onChange={setScreenshots} table="lis_screenshots" onEnsureSetup={ensureSetupSaved} />
          <ScreenshotGallery screenshots={screenshots} onDelete={(id) => setScreenshots((prev) => prev.filter((s) => s.id !== id))} />
        </div>

        <div className="p-4 rounded-lg bg-gray-900 border border-gray-800">
          <label className="block text-xs mb-1 text-gray-400">Notes</label>
          <textarea value={form.notes} onChange={(e) => update("notes", e.target.value)} rows={3} className="w-full px-3 py-2 rounded-lg bg-black border border-gray-700 resize-none text-sm" />
        </div>

        {error && <div className="p-3 rounded-lg bg-red-900/40 border border-red-700 text-red-200 text-sm">{error}</div>}
        {draftSavedAt && <div className="p-3 rounded-lg bg-yellow-900/40 border border-yellow-700 text-yellow-100 text-sm">📝 Draft saved</div>}
        {saved && <div className="p-3 rounded-lg bg-green-900/40 border border-green-700 text-green-200 text-sm">✅ Saved — redirecting...</div>}

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <button type="button" onClick={handleSaveDraft} disabled={savingDraft || saving} className="w-full py-4 rounded-lg font-bold disabled:opacity-50 bg-yellow-800 hover:bg-yellow-700 text-white">
            {savingDraft ? "Saving..." : "📝 Save Draft"}
          </button>
          <button type="button" onClick={handleSaveFinal} disabled={saving || savingDraft || !canSaveFinal} className={`w-full py-4 rounded-lg font-bold disabled:opacity-50 ${canSaveFinal ? "bg-rose-700 hover:bg-rose-600" : "bg-gray-800"}`}>
            {saving ? "Saving..." : canSaveFinal ? "✅ Save as Final" : "💾 All 5 steps must pass"}
          </button>
        </div>
      </div>
    </main>
  );
}

export default function LisPage() {
  return (
    <Suspense fallback={<main className="min-h-screen p-6 bg-black text-white"><div className="max-w-3xl mx-auto text-gray-400">Loading LIS...</div></main>}>
      <LisPageContent />
    </Suspense>
  );
}
