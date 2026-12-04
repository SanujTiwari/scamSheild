import { useState, useEffect } from "react";
import { ShieldAlert, Users, FileCheck2, RefreshCcw, Clock, Check, X } from "lucide-react";
import toast from "react-hot-toast";

import Navbar from "../components/Navbar";
import LoadingSpinner from "../components/LoadingSpinner";
import { getAdminStats, getAdminReports, updateReportStatus } from "../services/adminService";

export default function AdminDashboard() {
  const [stats, setStats] = useState(null);
  const [reports, setReports] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState("all");

  const loadAdminData = async () => {
    setIsLoading(true);
    try {
      const [statsRes, reportsRes] = await Promise.all([
        getAdminStats(),
        getAdminReports(),
      ]);
      setStats(statsRes.stats);
      setReports(reportsRes.reports || []);
    } catch (error) {
      toast.error(error.response?.data?.message || "Admin access required.");
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const [statsRes, reportsRes] = await Promise.all([
          getAdminStats(),
          getAdminReports(),
        ]);
        if (active) {
          setStats(statsRes.stats);
          setReports(reportsRes.reports || []);
        }
      } catch (error) {
        if (active) toast.error(error.response?.data?.message || "Admin access required.");
      } finally {
        if (active) setIsLoading(false);
      }
    })();
    return () => { active = false; };
  }, []);

  const handleStatusUpdate = async (reportId, newStatus) => {
    try {
      await updateReportStatus(reportId, newStatus);
      setReports((prev) => prev.map((r) => (r.id === reportId ? { ...r, status: newStatus } : r)));
      toast.success(`Report status updated to ${newStatus}`);
    } catch {
      toast.error("Failed to update report status");
    }
  };

  const filteredReports = reports.filter(
    (r) => statusFilter === "all" || r.status.toLowerCase() === statusFilter.toLowerCase()
  );

  return (
    <div className="min-h-screen bg-[#0A0F18] text-slate-100">
      <Navbar />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h1 className="text-2xl font-semibold text-slate-100">Admin Moderation Console</h1>
            <p className="text-sm text-slate-400 mt-0.5">
              Review community-submitted scam reports and monitor platform totals.
            </p>
          </div>
          <button
            type="button"
            onClick={loadAdminData}
            className="px-3 py-1.5 rounded-md border border-slate-800 bg-[#0F172A] hover:bg-slate-800 text-xs text-slate-300 flex items-center gap-1.5 cursor-pointer self-start"
          >
            <RefreshCcw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {isLoading ? (
          <LoadingSpinner message="Loading admin console..." />
        ) : (
          <>
            {stats && (
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A]">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Registered Users</span>
                    <Users className="w-4 h-4 text-slate-500" />
                  </div>
                  <p className="font-mono text-2xl font-bold text-slate-100 mt-2">{stats.totalUsers}</p>
                </div>

                <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A]">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Total Scans</span>
                    <FileCheck2 className="w-4 h-4 text-slate-500" />
                  </div>
                  <p className="font-mono text-2xl font-bold text-slate-100 mt-2">{stats.totalScans}</p>
                </div>

                <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A]">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Critical Scans</span>
                    <ShieldAlert className="w-4 h-4 text-rose-400" />
                  </div>
                  <p className="font-mono text-2xl font-bold text-rose-400 mt-2">{stats.criticalScans}</p>
                </div>

                <div className="p-5 rounded-lg border border-slate-800 bg-[#0F172A]">
                  <div className="flex items-center justify-between text-xs text-slate-400">
                    <span>Pending Reports</span>
                    <Clock className="w-4 h-4 text-amber-400" />
                  </div>
                  <p className="font-mono text-2xl font-bold text-amber-400 mt-2">{stats.pendingReports}</p>
                </div>
              </div>
            )}

            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-200">
                  Community Reports ({filteredReports.length})
                </h2>
                <select
                  value={statusFilter}
                  onChange={(e) => setStatusFilter(e.target.value)}
                  className="px-3 py-1.5 rounded-md bg-[#0F172A] border border-slate-800 text-xs text-slate-200 outline-none"
                >
                  <option value="all">All Statuses</option>
                  <option value="pending">Pending</option>
                  <option value="under review">Under Review</option>
                  <option value="confirmed">Confirmed</option>
                  <option value="resolved">Resolved</option>
                  <option value="rejected">Rejected</option>
                </select>
              </div>

              <div className="space-y-3">
                {filteredReports.map((r) => (
                  <div key={r.id} className="p-5 rounded-lg border border-slate-800 bg-[#0F172A] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                          {r.scam_type}
                        </span>
                        <span className="text-xs font-medium px-2 py-0.5 rounded border border-slate-700 text-slate-200">
                          {r.status}
                        </span>
                        {r.company_name && <span className="text-sm font-medium text-slate-100">{r.company_name}</span>}
                      </div>
                      <p className="text-sm text-slate-300">{r.description}</p>
                      <p className="text-xs text-slate-500">
                        Submitted by {r.user_email || "User"} · {new Date(r.created_at).toLocaleString()}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2 flex-shrink-0">
                      <button
                        type="button"
                        onClick={() => handleStatusUpdate(r.id, "Under Review")}
                        className="px-2.5 py-1.5 rounded border border-slate-700 hover:bg-slate-800 text-xs text-slate-200 cursor-pointer"
                      >
                        Under Review
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStatusUpdate(r.id, "Confirmed")}
                        className="px-2.5 py-1.5 rounded border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-xs text-rose-300 flex items-center gap-1 cursor-pointer"
                      >
                        <Check className="w-3 h-3" /> Confirm
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStatusUpdate(r.id, "Rejected")}
                        className="px-2.5 py-1.5 rounded border border-slate-700 hover:bg-slate-800 text-xs text-slate-400 flex items-center gap-1 cursor-pointer"
                      >
                        <X className="w-3 h-3" /> Reject
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </>
        )}
      </main>
    </div>
  );
}
