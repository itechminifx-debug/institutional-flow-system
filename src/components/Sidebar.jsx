"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const GROUPS = [
  {
    title: "Oracle",
    links: [
      { href: "/oracle", label: "Oracle Reading" },
      { href: "/oracle/journal", label: "Oracle Journal" },
      { href: "/oracle/history", label: "Oracle History" },
      { href: "/oracle/manual", label: "Oracle Manual" },
    ],
  },
  {
    title: "Research",
    links: [
      { href: "/decks", label: "Research Decks" },
      { href: "/decks/daily", label: "Daily Deck" },
      { href: "/decks/new", label: "New Deck" },
    ],
  },
  {
    title: "ICT Core",
    links: [
      { href: "/ict", label: "ICT Setup" },
      { href: "/ict/journal", label: "ICT Journal" },
      { href: "/ict/history", label: "ICT History" },
      { href: "/ict/manual", label: "ICT Manual" },
    ],
  },
  {
    title: "Trading",
    links: [
      { href: "/rejection-block", label: "Rejection Block" },
      { href: "/liquidity-sequence", label: "Liquidity Sequence" },
      { href: "/liquidity-sequence/history", label: "Sequence History" },
      { href: "/bos-rb", label: "BOS + RB" },
      { href: "/negotiation", label: "Negotiation" },
      { href: "/killzones", label: "Killzones" },
    ],
  },
  {
    title: "TS System",
    links: [
      { href: "/ts", label: "TS Setup" },
      { href: "/ts/journal", label: "TS Journal" },
      { href: "/ts/history", label: "TS History" },
      { href: "/ts/manual", label: "TS Manual" },
    ],
  },
  {
    title: "SLD System",
    links: [
      { href: "/sld", label: "SLD Setup" },
      { href: "/sld/journal", label: "SLD Journal" },
      { href: "/sld/history", label: "SLD History" },
      { href: "/sld/manual", label: "SLD Manual" },
    ],
  },
  {
    title: "AIDM System",
    links: [
      { href: "/aidm", label: "AIDM Setup" },
      { href: "/aidm/journal", label: "AIDM Journal" },
      { href: "/aidm/history", label: "AIDM History" },
      { href: "/aidm/manual", label: "AIDM Manual" },
    ],
  },
  {
    title: "CRIM System",
    links: [
      { href: "/crim", label: "CRIM Setup" },
      { href: "/crim/journal", label: "CRIM Journal" },
      { href: "/crim/history", label: "CRIM History" },
      { href: "/crim/manual", label: "CRIM Manual" },
    ],
  },
  {
    title: "SMC System",
    links: [
      { href: "/smc", label: "SMC Setup" },
      { href: "/smc/journal", label: "SMC Journal" },
      { href: "/smc/history", label: "SMC History" },
      { href: "/smc/manual", label: "SMC Manual" },
    ],
  },
  {
    title: "LIS System",
    links: [
      { href: "/lis", label: "LIS Setup" },
      { href: "/lis/journal", label: "LIS Journal" },
      { href: "/lis/history", label: "LIS History" },
      { href: "/lis/manual", label: "LIS Manual" },
    ],
  },
  {
    title: "LQE System",
    links: [
      { href: "/lqe", label: "LQE Setup" },
      { href: "/lqe/journal", label: "LQE Journal" },
      { href: "/lqe/history", label: "LQE History" },
      { href: "/lqe/manual", label: "LQE Manual" },
    ],
  },
  {
    title: "FWT System",
    links: [
      { href: "/fwt", label: "FWT Setup" },
      { href: "/fwt/journal", label: "FWT Journal" },
      { href: "/fwt/history", label: "FWT History" },
      { href: "/fwt/manual", label: "FWT Manual" },
    ],
  },
  {
    title: "APX System",
    links: [
      { href: "/apx", label: "APX Setup" },
      { href: "/apx/journal", label: "APX Journal" },
      { href: "/apx/history", label: "APX History" },
      { href: "/apx/manual", label: "APX Manual" },
    ],
  },
  // CRT — New Group
  {
    title: "CRT System",
    links: [
      { href: "/crt", label: "CRT Setup" },
      { href: "/crt/journal", label: "CRT Journal" },
      { href: "/crt/history", label: "CRT History" },
      { href: "/crt/manual", label: "CRT Manual" },
    ],
  },
  {
    title: "ADS System",
    links: [
      { href: "/ads", label: "ADS Setup" },
      { href: "/ads/journal", label: "ADS Journal" },
      { href: "/ads/history", label: "ADS History" },
      { href: "/ads/manual", label: "ADS Manual" },
    ],
  },
  {
    title: "AMS System",
    links: [
      { href: "/ams", label: "AMS Setup" },
      { href: "/ams/journal", label: "AMS Journal" },
      { href: "/ams/history", label: "AMS History" },
      { href: "/ams/manual", label: "AMS Manual" },
    ],
  },
  {
    title: "Layers System",
    links: [
      { href: "/layers", label: "Layers Setup" },
      { href: "/layers/journal", label: "Layers Journal" },
      { href: "/layers/history", label: "Layers History" },
    ],
  },
  {
    title: "AMD System",
    links: [
      { href: "/amd", label: "AMD Setup" },
      { href: "/amd/journal", label: "AMD Journal" },
      { href: "/amd/history", label: "AMD History" },
    ],
  },
  {
    title: "Structure",
    links: [
      { href: "/mss", label: "MSS" },
      { href: "/mss-zones", label: "MSS Zones" },
      { href: "/premium-discount", label: "Premium/Discount" },
      { href: "/liquidity", label: "Liquidity" },
      { href: "/liquidity-zone", label: "Liquidity Zone" },
      { href: "/sweeps", label: "Sweeps" },
      { href: "/traps", label: "Traps" },
    ],
  },
  {
    title: "Bot System",
    links: [
      { href: "/bot", label: "L&I Bot" },
      { href: "/crt-bot", label: "CRT Bot" },
      { href: "/smart-money", label: "SMC + CRT Bot" },  // 👈 NEW BOT ADDED HERE
      { href: "/sr-flip", label: "SR Flip Bot" },
      { href: "/apex-lis", label: "Apex LIS Bot" },
      { href: "/idm-detector", label: "IDM Detector" },
     { href: "/sequence-board", label: "Sequence Board" },
      { href: "/oracle-master", label: "Oracle Master AI" },
      { href: "/forex-scanner", label: "Forex Scanner" },
    ],
  },
  {
    title: "Analysis",
    links: [
      { href: "/chart-checklist", label: "Chart" },
      { href: "/trend", label: "Trend" },
      { href: "/confluence", label: "Confluence" },
      { href: "/scanner", label: "Scanner" },
      { href: "/integrated", label: "Integrated" },
      { href: "/rb-validator", label: "RB Validator" },
      { href: "/ce-tracker", label: "CE Tracker" },
    ],
  },
  {
    title: "Journal",
    links: [
      { href: "/setups", label: "My Setups" },
      { href: "/trade", label: "Trade" },
      { href: "/journal", label: "Journal" },
      { href: "/stats", label: "Stats" },
      { href: "/review", label: "Review" },
      { href: "/plan", label: "Plan" },
      { href: "/notes", label: "Notes" },
    ],
  },
  {
    title: "System",
    links: [
      { href: "/dashboard", label: "Dashboard" },
      { href: "/mindset", label: "Mindset" },
      { href: "/news", label: "News" },
      { href: "/manual", label: "Manual" },
      { href: "/settings", label: "Settings" },
    ],
  },
];

const ALL_LINKS = GROUPS.flatMap((g) => g.links);

function computeActiveHref(pathname) {
  if (!pathname) return null;
  const matches = ALL_LINKS.filter(
    (l) => pathname === l.href || pathname.startsWith(l.href + "/")
  );
  if (matches.length === 0) return null;
  return matches.sort((a, b) => b.href.length - a.href.length)[0].href;
}

export default function Sidebar() {
  const pathname = usePathname();
  const activeHref = computeActiveHref(pathname);

  return (
    <aside className="fixed top-0 left-0 z-40 h-screen w-[150px] md:w-[220px] bg-black border-r border-gray-800 overflow-y-auto pt-3">
        <div className="px-4 pb-3 border-b border-gray-800">
          <Link href="/dashboard" className="font-bold text-sm">IFS</Link>
        </div>

        <nav className="px-2 py-3 space-y-4">
          {GROUPS.map((group) => {
            const isOracle = group.title === "Oracle";
            const isResearch = group.title === "Research";
            const isIct = group.title === "ICT Core";
            const isTs = group.title === "TS System";
            const isSldGroup = group.title === "SLD System";
            const isAidmGroup = group.title === "AIDM System";
            const isCrimGroup = group.title === "CRIM System";
            const isSmcGroup = group.title === "SMC System";
            const isLqeGroup = group.title === "LQE System";
            const isFwtGroup = group.title === "FWT System";
            const isApxGroup = group.title === "APX System"; 
            const isCrtGroup = group.title === "CRT System"; 
            const isAdsGroup = group.title === "ADS System";
            const isAmsGroup = group.title === "AMS System";
            const isLayersGroup = group.title === "Layers System";
            const isAmdGroup = group.title === "AMD System";
            const isLisGroup = group.title === "LIS System";
            const isBotGroup = group.title === "Bot System";

            const isSystemGroup =
              isOracle || isResearch || isIct || isTs || isSldGroup || isAidmGroup || isCrimGroup || isSmcGroup || isLqeGroup ||
              isFwtGroup || isApxGroup || isCrtGroup || isAdsGroup || isAmsGroup || isLayersGroup || isAmdGroup || isLisGroup || isBotGroup;

            return (
              <div key={group.title}>
                <p
                  className={`px-3 mb-1 text-[10px] uppercase tracking-wider font-semibold ${
                    isOracle
                      ? "text-fuchsia-400"
                      : isResearch
                      ? "text-indigo-400"
                      : isIct
                      ? "text-cyan-400"
                      : isTs
                      ? "text-violet-400"
                      : isSldGroup
                      ? "text-emerald-400"
                      : isAidmGroup
                      ? "text-sky-400"
                      : isCrimGroup
                      ? "text-amber-400"
                      : isSmcGroup
                      ? "text-orange-400"
                      : isLqeGroup
                      ? "text-orange-400"
                      : isFwtGroup
                      ? "text-teal-400"
                      : isApxGroup
                      ? "text-yellow-400"
                      : isCrtGroup
                      ? "text-teal-400" 
                      : isAdsGroup
                      ? "text-amber-400"
                      : isAmsGroup
                      ? "text-red-400"
                      : isLayersGroup
                      ? "text-purple-400"
                      : isAmdGroup
                      ? "text-blue-400"
                      : isLisGroup
                      ? "text-rose-400"
                      : isBotGroup
                      ? "text-lime-400"
                      : "text-gray-500"
                  }`}
                >
                  {group.title}
                </p>
                <div
                  className={`space-y-0.5 ${
                    isSystemGroup
                      ? isOracle
                        ? "pl-2 border-l-2 border-fuchsia-800/60 ml-2"
                        : isResearch
                        ? "pl-2 border-l-2 border-indigo-800/60 ml-2"
                        : isIct
                        ? "pl-2 border-l-2 border-cyan-800/60 ml-2"
                        : isTs
                        ? "pl-2 border-l-2 border-violet-800/60 ml-2"
                        : isSldGroup
                        ? "pl-2 border-l-2 border-emerald-800/60 ml-2"
                        : isAidmGroup
                        ? "pl-2 border-l-2 border-sky-800/60 ml-2"
                        : isCrimGroup
                        ? "pl-2 border-l-2 border-amber-800/60 ml-2"
                        : isSmcGroup
                        ? "pl-2 border-l-2 border-orange-800/60 ml-2"
                        : isLqeGroup
                        ? "pl-2 border-l-2 border-orange-800/60 ml-2"
                        : isFwtGroup
                        ? "pl-2 border-l-2 border-teal-800/60 ml-2"
                        : isApxGroup
                        ? "pl-2 border-l-2 border-yellow-800/60 ml-2"
                        : isCrtGroup
                        ? "pl-2 border-l-2 border-teal-800/60 ml-2" 
                        : isAdsGroup
                        ? "pl-2 border-l-2 border-amber-800/60 ml-2"
                        : isAmsGroup
                        ? "pl-2 border-l-2 border-red-800/60 ml-2"
                        : isLayersGroup
                        ? "pl-2 border-l-2 border-purple-800/60 ml-2"
                        : isLisGroup
                        ? "pl-2 border-l-2 border-rose-800/60 ml-2"
                        : isBotGroup
                        ? "pl-2 border-l-2 border-lime-800/60 ml-2"
                        : "pl-2 border-l-2 border-blue-800/60 ml-2"
                      : ""
                  }`}
                >
                  {group.links.map((link) => {
                    const active = link.href === activeHref;
                    return (
                      <Link
                        key={link.href}
                        href={link.href}
                        className={`block px-3 py-1.5 rounded-md text-xs transition ${
                          active
                            ? isOracle
                              ? "bg-fuchsia-600 text-white font-medium"
                              : isAidmGroup
                              ? "bg-sky-600 text-white font-medium"
                              : isCrimGroup
                              ? "bg-amber-600 text-white font-medium"
                              : isApxGroup
                              ? "bg-yellow-600 text-white font-medium"
                              : isCrtGroup
                              ? "bg-teal-600 text-white font-medium"
                              : isLisGroup
                              ? "bg-rose-600 text-white font-medium"
                              : isBotGroup
                              ? "bg-lime-600 text-white font-medium"
                              : "bg-blue-600 text-white font-medium"
                            : "text-gray-400 hover:text-white hover:bg-gray-900"
                        }`}
                      >
                        {link.label}
                      </Link>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
    </aside>
  );
}