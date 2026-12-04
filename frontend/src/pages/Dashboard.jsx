import { useState, useEffect, useCallback } from "react";
import {
  Activity,
  ShieldAlert,
  Flag,
  RefreshCcw,
  Plus,
  Eye,
  FileDown,
  AlertTriangle,
  Database,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Cell,
} from "recharts";

import Navbar from "../components/Navbar";
import LoadingSpinner from "../components/LoadingSpinner";
import RiskCard from "../components/RiskCard";
import { getAnalytics, getSingleScan } from "../services/scanService";
import { generateAnalysisPDF } from "../utils/pdfExport";

function Dashboard() {
  const navigate = useNavigate();
  const [analytics, setAnalytics] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [scanType, setScanType] = useState("all");
  const [startDate, setStartDate] = useState("");
  const [endDate, setEndDate] = useState("");
  const [selectedScan, setSelectedScan] = useState(null);

  const loadAnalytics = useCallback(async () => {
    setIsLoading(true);
    try {
      const params = {};
      if (scanType !== "all") params.scanType = scanType;
      if (startDate) params.startDate = startDate;
      if (endDate) params.endDate = endDate;

      const res = await getAnalytics(params);
      setAnalytics(res.analytics);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to load overview analytics");
    } finally {
      setIsLoading(false);
    }
  }, [scanType, startDate, endDate]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const params = {};
        if (scanType !== "all") params.scanType = scanType;
        if (startDate) params.startDate = startDate;
        if (endDate) params.endDate = endDate;
        const res = await getAnalytics(params);
        if (active) setAnalytics(res.analytics);
      } catch (error) {
        if (active) toast.error(error.response?.data?.message || "Failed to load overview analytics");
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => { active = false; };
  }, [scanType, startDate, endDate]);

  const handleInspectScan = async (scanId) => {
    try {
      const res = await getSingleScan(scanId);
      setSelectedScan(res.scan);
    } catch {
      toast.error("Failed to load scan details");
    }
  };

  const getTitle = (scan) => {
    const d = scan.input_data || {};
    if (scan.scan_type === "job") return `${d.title || "Job Scan"}${d.companyName ? ` — ${d.companyName}` : ""}`;
    if (scan.scan_type === "url") return d.url || "URL Scan";
    if (scan.scan_type === "message") return `${d.platform || "Message"} Scan`;
    if (scan.scan_type === "payment") return `Payment (${d.amount || "Request"})`;
    if (scan.scan_type === "recruiter") return d.name || d.email || "Recruiter Scan";
    return "Scan Record";
  };

  const riskChartData = analytics
    ? [
        { name: "Low Risk", count: analytics.riskDistribution.low, color: "#10B981" },
        { name: "Moderate", count: analytics.riskDistribution.moderate, color: "#F59E0B" },
        { name: "High Risk", count: analytics.riskDistribution.high, color: "#F97316" },
        { name: "Critical", count: analytics.riskDistribution.critical, color: "#F43F5E" },
      ]
    : [];

  return (
    <div className="min-h-screen bg-[#0A0F18] text-slate-100">
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        {/* Header & Filters */}
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h1 className="text-2xl font-semibold text-slate-100">Overview</h1>
            <p className="text-sm text-slate-400 mt-0.5">
              Real-time telemetry from your PostgreSQL scan records and community threat reports.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={scanType}
              onChange={(e) => setScanType(e.target.value)}
              aria-label="Filter by scanner category"
              className="px-3 py-1.5 rounded-md bg-[#0F172A] border border-slate-800 text-xs text-slate-200 focus:border-emerald-500 outline-none"
            >
              <option value="all">All Scanners</option>
              <option value="job">Job Scanner</option>
              <option value="url">URL Scanner</option>
              <option value="message">Message Scanner</option>
              <option value="payment">Payment Scanner</option>
              <option value="recruiter">Recruiter Scanner</option>
            </select>

            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              aria-label="Start date"
              className="px-2.5 py-1.5 rounded-md bg-[#0F172A] border border-slate-800 text-xs text-slate-200 focus:border-emerald-500 outline-none"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              aria-label="End date"
              className="px-2.5 py-1.5 rounded-md bg-[#0F172A] border border-slate-800 text-xs text-slate-200 focus:border-emerald-500 outline-none"
            />

            <button
              type="button"
              onClick={loadAnalytics}
              className="px-3 py-1.5 rounded-md border border-slate-800 bg-[#0F172A] hover:bg-slate-800 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer"
            >
              <RefreshCcw className="w-3.5 h-3.5" />
              Refresh
            </button>

            <button
              type="button"
              onClick={() => navigate("/scanner")}
              className="px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              New Scan
            </button>
          </div>
        </div>

        {isLoading ? (
          <LoadingSpinner message="Loading analytics from database..." />
        ) : !analytics || analytics.totalScans === 0 ? (
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-12 text-center space-y-3">
            <Activity className="w-10 h-10 text-slate-500 mx-auto" />
            <h2 className="text-lg font-medium text-slate-200">No scan records found</h2>
            <p className="text-sm text-slate-400 max-w-md mx-auto">
              Run your first job, URL, message, payment, or recruiter scan to populate real analytics and threat trends.
            </p>
            <div className="pt-2">
              <button
                type="button"
                onClick={() => navigate("/scanner")}
                className="px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white cursor-pointer"
              >
                Open Scanner
              </button>
            </div>
          </div>
        ) : (
          <>
            {/* KPI Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A]">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Total Scans</span>
                  <Activity className="w-4 h-4 text-slate-500" />
                </div>
                <p className="font-mono text-2xl font-bold text-slate-100 mt-2">{analytics.totalScans}</p>
                <p className="text-xs text-slate-500 mt-1">All recorded evaluations</p>
              </div>

              <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A]">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Unique Threats</span>
                  <ShieldAlert className="w-4 h-4 text-rose-400" />
                </div>
                <p className="font-mono text-2xl font-bold text-rose-400 mt-2">{analytics.uniqueThreats}</p>
                <p className="text-xs text-slate-500 mt-1">Distinct flagged entities (score ≥ 50)</p>
              </div>

              <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A]">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>High / Critical Scans</span>
                  <AlertTriangle className="w-4 h-4 text-amber-400" />
                </div>
                <p className="font-mono text-2xl font-bold text-amber-400 mt-2">
                  {analytics.riskDistribution.high + analytics.riskDistribution.critical}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {analytics.riskDistribution.critical} critical · {analytics.riskDistribution.high} high
                </p>
              </div>

              <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A]">
                <div className="flex items-center justify-between text-xs text-slate-400">
                  <span>Community Reports</span>
                  <Flag className="w-4 h-4 text-emerald-400" />
                </div>
                <p className="font-mono text-2xl font-bold text-slate-100 mt-2">
                  {analytics.communityReports.total_community_reports}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  {analytics.communityReports.confirmed_reports} confirmed · {analytics.communityReports.my_reports} yours
                </p>
              </div>
            </div>

            {/* Charts Row */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Daily Trends */}
              <div className="lg:col-span-2 p-5 rounded-lg border border-slate-800 bg-[#0F172A] space-y-4">
                <h2 className="text-sm font-semibold text-slate-200">Daily Scan & Threat Trends</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={analytics.dailyTrends}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                      <XAxis dataKey="date" stroke="#64748B" fontSize={11} />
                      <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#0F172A", borderColor: "#1E293B", fontSize: "12px" }}
                      />
                      <Area type="monotone" dataKey="total" name="Total Scans" stroke="#10B981" fill="#10B981" fillOpacity={0.15} />
                      <Area type="monotone" dataKey="flagged" name="Flagged (≥50)" stroke="#F43F5E" fill="#F43F5E" fillOpacity={0.2} />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              </div>

              {/* Risk Distribution */}
              <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A] space-y-4">
                <h2 className="text-sm font-semibold text-slate-200">Risk Distribution</h2>
                <div className="h-64">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={riskChartData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#1E293B" />
                      <XAxis dataKey="name" stroke="#64748B" fontSize={11} />
                      <YAxis stroke="#64748B" fontSize={11} allowDecimals={false} />
                      <Tooltip
                        contentStyle={{ backgroundColor: "#0F172A", borderColor: "#1E293B", fontSize: "12px" }}
                      />
                      <Bar dataKey="count" name="Scans" radius={[4, 4, 0, 0]}>
                        {riskChartData.map((entry, idx) => (
                          <Cell key={idx} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* Category Breakdown, Top Indicators & Detection Sources */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
              {/* Scanner Categories */}
              <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A] space-y-3">
                <h2 className="text-sm font-semibold text-slate-200">Scans by Category</h2>
                <div className="space-y-2.5">
                  {analytics.scamCategories.map((c) => (
                    <div key={c.category} className="space-y-1">
                      <div className="flex justify-between text-xs">
                        <span className="capitalize text-slate-300">{c.category}</span>
                        <span className="font-mono text-slate-400">{c.count}</span>
                      </div>
                      <div className="h-1.5 rounded bg-slate-800 overflow-hidden">
                        <div
                          className="h-full bg-emerald-500"
                          style={{ width: `${Math.round((c.count / Math.max(analytics.totalScans, 1)) * 100)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Most Frequently Detected Indicators */}
              <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A] space-y-3">
                <h2 className="text-sm font-semibold text-slate-200">Top Detected Indicators</h2>
                {analytics.topIndicators.length === 0 ? (
                  <p className="text-xs text-slate-500">No risk indicators recorded yet.</p>
                ) : (
                  <div className="space-y-2">
                    {analytics.topIndicators.slice(0, 5).map((ind, idx) => (
                      <div key={idx} className="flex items-start justify-between gap-2 text-xs border-b border-slate-800/70 pb-2 last:border-0">
                        <span className="text-slate-300 line-clamp-2">{ind.reason}</span>
                        <span className="font-mono text-slate-400 flex-shrink-0">{ind.occurrences}×</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Detection Source Breakdown */}
              <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A] space-y-3">
                <h2 className="text-sm font-semibold text-slate-200 flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-slate-400" />
                  Detection Source Breakdown
                </h2>
                <div className="space-y-2">
                  {analytics.detectionSources.map((src, idx) => (
                    <div key={idx} className="flex items-center justify-between text-xs px-3 py-2 rounded border border-slate-800 bg-[#0B111E]">
                      <span className="text-slate-200">{src.name}</span>
                      <span className="font-mono text-slate-400">{src.count} scans</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>

            {/* Recent Scan Activity */}
            <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-200">Recent Scan Activity</h2>
                <button
                  type="button"
                  onClick={() => navigate("/history")}
                  className="text-xs text-emerald-400 hover:text-emerald-300 cursor-pointer"
                >
                  View all history →
                </button>
              </div>
              <div className="divide-y divide-slate-800">
                {analytics.recentScans.map((scan) => (
                  <div key={scan.id} className="px-5 py-3 flex items-center justify-between gap-4 hover:bg-slate-900/40">
                    <div className="min-w-0">
                      <p className="text-sm text-slate-200 truncate">{getTitle(scan)}</p>
                      <p className="text-xs text-slate-500 capitalize">
                        {scan.scan_type} · {new Date(scan.created_at).toLocaleString()}
                      </p>
                    </div>
                    <div className="flex items-center gap-3 flex-shrink-0">
                      <span className="font-mono text-xs font-semibold text-slate-200">
                        {scan.risk_score}/100
                      </span>
                      <button
                        type="button"
                        onClick={() => handleInspectScan(scan.id)}
                        className="p-1.5 rounded border border-slate-800 hover:bg-slate-800 text-slate-300 cursor-pointer"
                        title="Inspect scan"
                      >
                        <Eye className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => generateAnalysisPDF(scan)}
                        className="p-1.5 rounded border border-slate-800 hover:bg-slate-800 text-slate-300 cursor-pointer"
                        title="Export PDF"
                      >
                        <FileDown className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}

        {/* Inspect Modal */}
        {selectedScan && (
          <div className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4 overflow-y-auto">
            <div className="max-w-4xl w-full max-h-[90vh] overflow-y-auto">
              <div className="flex justify-end mb-2">
                <button
                  type="button"
                  onClick={() => setSelectedScan(null)}
                  className="px-3 py-1 rounded bg-slate-800 text-xs text-slate-200 hover:bg-slate-700 cursor-pointer"
                >
                  Close
                </button>
              </div>
              <RiskCard scan={selectedScan} />
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

export default Dashboard;
