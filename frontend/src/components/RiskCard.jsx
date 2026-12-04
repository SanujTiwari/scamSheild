import { useState } from "react";
import {
  ShieldAlert,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Flag,
  FileDown,
  RotateCcw,
  Clock,
  Info,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import { generateAnalysisPDF } from "../utils/pdfExport";

export default function RiskCard({ scan, onReset }) {
  const navigate = useNavigate();
  const [expandedIdx, setExpandedIdx] = useState(null);
  const [showBreakdown, setShowBreakdown] = useState(false);

  if (!scan) return null;

  const score = scan.risk_score !== undefined ? scan.risk_score : scan.riskScore || 0;
  const level = scan.risk_level || scan.riskLevel || "Low Risk";
  const factors = scan.risk_factors || scan.riskFactors || [];
  const recommendations = scan.recommendations || [];
  const explanation = scan.ai_explanation || scan.aiExplanation || "";
  const confidence = scan.confidence;
  const evidenceCoverage = scan.evidenceCoverage;
  const calculationBreakdown = scan.calculationBreakdown;
  const checkedSources = scan.checkedSources || [];
  const sources = scan.sources || [];
  const unavailableChecks = scan.unavailableChecks || [];
  const confirmedMalicious = scan.confirmedMalicious;

  const getBadgeStyle = (s) => {
    if (s >= 75) return "bg-rose-500/15 text-rose-300 border-rose-500/40";
    if (s >= 50) return "bg-orange-500/15 text-orange-300 border-orange-500/40";
    if (s >= 25) return "bg-amber-500/15 text-amber-300 border-amber-500/40";
    return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
  };

  const getScoreColor = (s) => {
    if (s >= 75) return "text-rose-400";
    if (s >= 50) return "text-orange-400";
    if (s >= 25) return "text-amber-400";
    return "text-emerald-400";
  };

  const getSeverityBadge = (severity) => {
    if (severity === "Critical") return "bg-rose-500/15 text-rose-300 border-rose-500/30";
    if (severity === "High") return "bg-orange-500/15 text-orange-300 border-orange-500/30";
    if (severity === "Medium") return "bg-amber-500/15 text-amber-300 border-amber-500/30";
    return "bg-slate-800 text-slate-300 border-slate-700";
  };

  return (
    <div className="bg-[#0F172A] border border-slate-800 rounded-lg overflow-hidden">
      {/* Header Summary */}
      <div className="p-6 border-b border-slate-800 bg-[#0B111E] flex flex-col md:flex-row md:items-center justify-between gap-6">
        <div className="flex items-center gap-5">
          <div className="w-20 h-20 rounded-lg border border-slate-800 bg-[#0A0F18] flex flex-col items-center justify-center flex-shrink-0">
            <span className={`font-mono text-3xl font-bold ${getScoreColor(score)}`}>{score}</span>
            <span className="font-mono text-[10px] text-slate-500">/ 100</span>
          </div>

          <div className="space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`text-xs font-medium px-2.5 py-0.5 rounded border ${getBadgeStyle(score)}`}>
                {level}
              </span>
              {confirmedMalicious && (
                <span className="text-xs font-medium px-2.5 py-0.5 rounded border bg-rose-500/20 text-rose-300 border-rose-500/40">
                  Confirmed External Threat Match
                </span>
              )}
              {confidence !== undefined && confidence !== null && (
                <span className="text-xs font-mono px-2 py-0.5 rounded border border-slate-800 bg-slate-900 text-slate-300">
                  Confidence: {Math.round(confidence * 100)}%
                </span>
              )}
              {evidenceCoverage && (
                <span className="text-xs font-mono px-2 py-0.5 rounded border border-slate-800 bg-slate-900 text-slate-300">
                  Coverage: {evidenceCoverage.checkedSignals}/{evidenceCoverage.totalSignals} ({evidenceCoverage.coveragePercent}%)
                </span>
              )}
            </div>
            <h2 className="text-lg font-semibold text-slate-100">
              {score >= 75
                ? "Critical Threat Indicators Detected"
                : score >= 50
                  ? "High Risk Signals Identified"
                  : score >= 25
                    ? "Moderate Risk — Caution Advised"
                    : "Low Risk Profile"}
            </h2>
            {scan.created_at && (
              <p className="text-xs text-slate-400 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5" />
                Checked: {new Date(scan.created_at).toLocaleString()}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => generateAnalysisPDF(scan)}
            className="px-3 py-1.5 rounded-md border border-slate-700 bg-slate-900 hover:bg-slate-800 text-xs font-medium text-slate-200 flex items-center gap-1.5 cursor-pointer"
          >
            <FileDown className="w-3.5 h-3.5" />
            Export PDF
          </button>
          <button
            type="button"
            onClick={() => navigate("/report-scam", { state: { scan } })}
            className="px-3 py-1.5 rounded-md border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-medium text-rose-300 flex items-center gap-1.5 cursor-pointer"
          >
            <Flag className="w-3.5 h-3.5" />
            Report Scam
          </button>
          {onReset && (
            <button
              type="button"
              onClick={onReset}
              className="px-3 py-1.5 rounded-md border border-slate-700 hover:bg-slate-800 text-xs font-medium text-slate-300 flex items-center gap-1.5 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              New Scan
            </button>
          )}
        </div>
      </div>

      {/* Natural Language Assessment */}
      {explanation && (
        <div className="p-6 border-b border-slate-800 space-y-1.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Analysis Summary
          </h3>
          <p className="text-sm text-slate-200 leading-relaxed">{explanation}</p>
        </div>
      )}

      {/* Detected Indicators (Expandable) */}
      <div className="p-6 border-b border-slate-800 space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Detected Indicators ({factors.length})
          </h3>
          {calculationBreakdown && (
            <button
              type="button"
              onClick={() => setShowBreakdown(!showBreakdown)}
              className="text-xs text-emerald-400 hover:text-emerald-300 flex items-center gap-1 cursor-pointer"
            >
              {showBreakdown ? "Hide Calculation Breakdown" : "Show Calculation Breakdown"}
              {showBreakdown ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
          )}
        </div>

        {factors.length === 0 ? (
          <div className="p-4 rounded-md border border-emerald-500/20 bg-emerald-500/5 flex items-center gap-2.5 text-sm text-emerald-300">
            <CheckCircle2 className="w-4 h-4 flex-shrink-0" />
            <span>No specific scam or phishing indicators triggered in the evaluated input.</span>
          </div>
        ) : (
          <div className="space-y-2">
            {factors.map((factor, idx) => {
              const isOpen = expandedIdx === idx;
              return (
                <div
                  key={factor.id || idx}
                  className="rounded-md border border-slate-800 bg-[#0B111E] overflow-hidden"
                >
                  <button
                    type="button"
                    onClick={() => setExpandedIdx(isOpen ? null : idx)}
                    className="w-full px-4 py-3 flex items-center justify-between gap-3 text-left hover:bg-slate-900/60 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className={`text-[11px] font-medium px-2 py-0.5 rounded border flex-shrink-0 ${getSeverityBadge(factor.severity)}`}>
                        {factor.severity || "Medium"}
                      </span>
                      <div className="min-w-0">
                        <p className="text-sm text-slate-100 truncate">{factor.reason}</p>
                        <p className="text-xs text-slate-400">{factor.category}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 flex-shrink-0">
                      <span className="font-mono text-xs font-semibold text-slate-300">
                        +{factor.score || 0}
                      </span>
                      {isOpen ? (
                        <ChevronUp className="w-4 h-4 text-slate-400" />
                      ) : (
                        <ChevronDown className="w-4 h-4 text-slate-400" />
                      )}
                    </div>
                  </button>

                  {isOpen && (
                    <div className="px-4 py-3 border-t border-slate-800 bg-[#080C15] text-xs text-slate-300 space-y-1.5">
                      {factor.explanation && <p><span className="text-slate-400">Explanation:</span> {factor.explanation}</p>}
                      {factor.evidence && (
                        <p>
                          <span className="text-slate-400">Matched Evidence:</span>{" "}
                          <code className="px-1.5 py-0.5 rounded bg-slate-900 text-amber-300 font-mono">
                            {factor.evidence}
                          </code>
                        </p>
                      )}
                      {factor.baseWeight !== undefined && (
                        <p>
                          <span className="text-slate-400">Weight:</span> Base {factor.baseWeight} → Applied +{factor.score}
                          {factor.deduplicatedNote ? ` (${factor.deduplicatedNote})` : ""}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Detailed Calculation Breakdown */}
        {showBreakdown && calculationBreakdown && (
          <div className="mt-4 p-4 rounded-md border border-slate-800 bg-[#080C15] space-y-3">
            <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Score Calculation Breakdown
            </h4>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div className="p-2.5 rounded border border-slate-800 bg-[#0F172A]">
                <span className="text-slate-400 block">Raw Indicator Sum</span>
                <span className="font-mono text-sm font-semibold text-slate-100">
                  {calculationBreakdown.rawScore ?? 0}
                </span>
              </div>
              <div className="p-2.5 rounded border border-slate-800 bg-[#0F172A]">
                <span className="text-slate-400 block">Deduplicated Score</span>
                <span className="font-mono text-sm font-semibold text-slate-100">
                  {calculationBreakdown.deduplicatedScore ?? 0}
                </span>
              </div>
              <div className="p-2.5 rounded border border-slate-800 bg-[#0F172A]">
                <span className="text-slate-400 block">Normalized Rule Score</span>
                <span className="font-mono text-sm font-semibold text-slate-100">
                  {calculationBreakdown.normalizedScore ?? score}
                </span>
              </div>
              <div className="p-2.5 rounded border border-slate-800 bg-[#0F172A]">
                <span className="text-slate-400 block">Final Hybrid Score</span>
                <span className={`font-mono text-sm font-semibold ${getScoreColor(score)}`}>
                  {score}/100
                </span>
              </div>
            </div>

            {calculationBreakdown.hybridWeights && (
              <div className="text-xs text-slate-400 flex flex-wrap gap-4 pt-1">
                <span>
                  Rule Engine: <strong className="text-slate-200">{calculationBreakdown.hybridWeights.ruleScore}</strong> ({Math.round(calculationBreakdown.hybridWeights.ruleWeight * 100)}%)
                </span>
                {calculationBreakdown.hybridWeights.aiScore !== null && (
                  <span>
                    Gemini AI: <strong className="text-slate-200">{calculationBreakdown.hybridWeights.aiScore}</strong> ({Math.round(calculationBreakdown.hybridWeights.aiWeight * 100)}%)
                  </span>
                )}
                {calculationBreakdown.hybridWeights.intelScore !== null && (
                  <span>
                    Threat Intel: <strong className="text-slate-200">{calculationBreakdown.hybridWeights.intelScore}</strong> ({Math.round(calculationBreakdown.hybridWeights.intelWeight * 100)}%)
                  </span>
                )}
                {calculationBreakdown.confirmedMaliciousOverride && (
                  <span className="text-rose-400 font-medium">
                    Confirmed Malicious Floor Applied (≥ 85)
                  </span>
                )}
              </div>
            )}
          </div>
        )}
      </div>

      {/* External Intelligence & Unavailable Checks */}
      <div className="p-6 border-b border-slate-800 grid grid-cols-1 md:grid-cols-2 gap-6">
        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Intelligence Sources Checked
          </h3>
          {checkedSources.length > 0 ? (
            <div className="space-y-1.5">
              {checkedSources.map((src, i) => (
                <div key={i} className="flex items-center justify-between text-xs px-3 py-2 rounded border border-slate-800 bg-[#0B111E]">
                  <span className="text-slate-200 font-medium">{src.name}</span>
                  <span className={`font-mono ${src.status.includes("Threat") || src.status.includes("Match") || src.status.includes("Invalid") ? "text-rose-400" : "text-slate-400"}`}>
                    {src.status}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="flex flex-wrap gap-1.5">
              {sources.map((s, i) => (
                <span key={i} className="text-xs px-2.5 py-1 rounded border border-slate-800 bg-[#0B111E] text-slate-300">
                  {s}
                </span>
              ))}
            </div>
          )}
        </div>

        <div className="space-y-2.5">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Unavailable / Skipped Checks
          </h3>
          {unavailableChecks.length === 0 ? (
            <p className="text-xs text-slate-400 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5" />
              All applicable checks for this scan type completed.
            </p>
          ) : (
            <div className="space-y-1.5">
              {unavailableChecks.map((u, i) => (
                <div key={i} className="flex items-center justify-between gap-2 text-xs px-3 py-2 rounded border border-slate-800/80 bg-[#0B111E]/60">
                  <span className="text-slate-300">{u.source}</span>
                  <span className="text-slate-500 text-right truncate max-w-[220px]" title={u.reason}>
                    {u.reason}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Recommended Actions */}
      <div className="p-6 space-y-2.5">
        <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
          Recommended Actions
        </h3>
        <ul className="space-y-1.5">
          {recommendations.map((rec, i) => (
            <li key={i} className="text-sm text-slate-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 flex-shrink-0 mt-0.5" />
              <span>{rec}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
