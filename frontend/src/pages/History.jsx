import { useState, useEffect, useMemo } from "react";
import {
  Search,
  Trash2,
  Eye,
  FileDown,
  Briefcase,
  MessageSquare,
  CreditCard,
  UserCheck,
  Globe,
  History as HistoryIcon,
} from "lucide-react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";

import Navbar from "../components/Navbar";
import LoadingSpinner from "../components/LoadingSpinner";
import RiskCard from "../components/RiskCard";
import { getScanHistory, deleteScan } from "../services/scanService";
import { generateAnalysisPDF } from "../utils/pdfExport";

export default function History() {
  const navigate = useNavigate();
  const [scans, setScans] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedScan, setSelectedScan] = useState(null);
  const [typeFilter, setTypeFilter] = useState("all");
  const [levelFilter, setLevelFilter] = useState("all");

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await getScanHistory();
        if (active) setScans(res?.scans || []);
      } catch {
        if (active) toast.error("Failed to load scan history");
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const filteredScans = useMemo(() => {
    return scans.filter((s) => {
      const type = s.scan_type || "job";
      const score = s.risk_score || 0;
      const text = JSON.stringify(s.input_data || {}).toLowerCase();

      const matchesSearch = !searchQuery || text.includes(searchQuery.toLowerCase());
      const matchesType = typeFilter === "all" || type === typeFilter;
      const matchesLevel =
        levelFilter === "all" ||
        (levelFilter === "critical" && score >= 75) ||
        (levelFilter === "high" && score >= 50 && score < 75) ||
        (levelFilter === "moderate" && score >= 25 && score < 50) ||
        (levelFilter === "low" && score < 25);

      return matchesSearch && matchesType && matchesLevel;
    });
  }, [scans, searchQuery, typeFilter, levelFilter]);

  const handleDelete = async (id) => {
    if (!window.confirm("Delete this scan record permanently?")) return;
    try {
      await deleteScan(id);
      setScans((prev) => prev.filter((s) => s.id !== id));
      if (selectedScan?.id === id) setSelectedScan(null);
      toast.success("Scan record deleted");
    } catch {
      toast.error("Failed to delete scan record");
    }
  };

  const getTypeIcon = (type) => {
    if (type === "message") return <MessageSquare className="w-4 h-4 text-sky-400" />;
    if (type === "payment") return <CreditCard className="w-4 h-4 text-amber-400" />;
    if (type === "recruiter") return <UserCheck className="w-4 h-4 text-violet-400" />;
    if (type === "url") return <Globe className="w-4 h-4 text-emerald-400" />;
    return <Briefcase className="w-4 h-4 text-slate-300" />;
  };

  const getTitle = (scan) => {
    const data = scan.input_data || {};
    if (scan.scan_type === "job") return `${data.title || "Job Scan"}${data.companyName ? ` — ${data.companyName}` : ""}`;
    if (scan.scan_type === "message") return `Message (${data.platform || "Direct"})`;
    if (scan.scan_type === "payment") return `Payment (${data.amount || "Request"})`;
    if (scan.scan_type === "recruiter") return `Recruiter: ${data.name || data.email || "Unknown"}`;
    if (scan.scan_type === "url") return data.url || "URL Scan";
    return "Scan Record";
  };

  const getScoreBadge = (score) => {
    if (score >= 75) return "bg-rose-500/15 text-rose-300 border-rose-500/30";
    if (score >= 50) return "bg-orange-500/15 text-orange-300 border-orange-500/30";
    if (score >= 25) return "bg-amber-500/15 text-amber-300 border-amber-500/30";
    return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
  };

  return (
    <div className="min-h-screen bg-[#0A0F18] text-slate-100">
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h1 className="text-2xl font-semibold text-slate-100">Scan History</h1>
            <p className="text-sm text-slate-400 mt-0.5">
              Search, inspect, delete, or export PDF reports for your past scans.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate("/scanner")}
            className="px-3.5 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 text-xs font-medium text-white cursor-pointer self-start sm:self-auto"
          >
            New Scan
          </button>
        </div>

        {/* Filters */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search by title, company, URL, email, or message text..."
              className="w-full pl-9 pr-3 py-2 rounded-md bg-[#0F172A] border border-slate-800 text-sm text-slate-100 focus:border-emerald-500 outline-none"
            />
          </div>

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            aria-label="Filter by category"
            className="px-3 py-2 rounded-md bg-[#0F172A] border border-slate-800 text-xs text-slate-200 outline-none"
          >
            <option value="all">All Categories</option>
            <option value="job">Job</option>
            <option value="url">URL</option>
            <option value="message">Message</option>
            <option value="payment">Payment</option>
            <option value="recruiter">Recruiter</option>
          </select>

          <select
            value={levelFilter}
            onChange={(e) => setLevelFilter(e.target.value)}
            aria-label="Filter by risk level"
            className="px-3 py-2 rounded-md bg-[#0F172A] border border-slate-800 text-xs text-slate-200 outline-none"
          >
            <option value="all">All Risk Levels</option>
            <option value="critical">Critical Risk (75–100)</option>
            <option value="high">High Risk (50–74)</option>
            <option value="moderate">Moderate Risk (25–49)</option>
            <option value="low">Low Risk (0–24)</option>
          </select>
        </div>

        {isLoading ? (
          <LoadingSpinner message="Loading scan history..." />
        ) : filteredScans.length === 0 ? (
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-12 text-center space-y-2">
            <HistoryIcon className="w-8 h-8 text-slate-500 mx-auto" />
            <p className="text-sm font-medium text-slate-200">No matching scan records</p>
            <p className="text-xs text-slate-400">
              {scans.length === 0 ? "Run a scan to start building your history." : "Try adjusting your search or filters."}
            </p>
          </div>
        ) : (
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-hidden divide-y divide-slate-800">
            {filteredScans.map((scan) => (
              <div
                key={scan.id}
                className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 hover:bg-slate-900/40"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <div className="p-2 rounded border border-slate-800 bg-[#0B111E] flex-shrink-0">
                    {getTypeIcon(scan.scan_type)}
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-100 truncate">{getTitle(scan)}</p>
                    <p className="text-xs text-slate-400 capitalize">
                      {scan.scan_type} · {new Date(scan.created_at).toLocaleString()}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 flex-shrink-0">
                  <span className={`text-xs font-mono px-2.5 py-0.5 rounded border ${getScoreBadge(scan.risk_score)}`}>
                    {scan.risk_score}/100 · {scan.risk_level}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedScan(scan)}
                    className="p-1.5 rounded border border-slate-800 hover:bg-slate-800 text-slate-300 cursor-pointer"
                    title="Inspect details"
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
                  <button
                    type="button"
                    onClick={() => handleDelete(scan.id)}
                    className="p-1.5 rounded border border-slate-800 hover:bg-rose-500/10 hover:border-rose-500/30 text-rose-400 cursor-pointer"
                    title="Delete scan"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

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
