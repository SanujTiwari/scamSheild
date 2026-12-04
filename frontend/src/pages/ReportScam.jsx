import { useState, useEffect, useCallback } from "react";
import { useLocation } from "react-router-dom";
import toast from "react-hot-toast";
import { Flag, Send, Search, CheckCircle2, Clock } from "lucide-react";

import Navbar from "../components/Navbar";
import LoadingSpinner from "../components/LoadingSpinner";
import {
  submitScamReport,
  getCommunityReports,
  getMyReports,
  updateReportStatus,
} from "../services/reportService";

export default function ReportScam() {
  const location = useLocation();
  const initialScan = location.state?.scan;

  const [activeTab, setActiveTab] = useState(initialScan ? "submit" : "community");
  const [communityReports, setCommunityReports] = useState([]);
  const [myReports, setMyReports] = useState([]);
  const [loading, setLoading] = useState(false);

  const [searchQ, setSearchQ] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");

  const [formData, setFormData] = useState({
    scanId: initialScan?.id || null,
    scamType: initialScan?.scan_type || "job",
    companyName: initialScan?.input_data?.companyName || "",
    recruiterInfo:
      initialScan?.input_data?.email ||
      initialScan?.input_data?.url ||
      initialScan?.input_data?.senderEmail ||
      initialScan?.input_data?.name ||
      "",
    description: initialScan?.ai_explanation || "",
    evidence: "",
  });
  const [submitting, setSubmitting] = useState(false);

  const loadCommunity = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getCommunityReports({
        q: searchQ || undefined,
        scamType: typeFilter !== "all" ? typeFilter : undefined,
        status: statusFilter !== "all" ? statusFilter : undefined,
      });
      setCommunityReports(res.reports || []);
    } catch {
      toast.error("Failed to load community reports");
    } finally {
      setLoading(false);
    }
  }, [searchQ, typeFilter, statusFilter]);

  const loadMine = useCallback(async () => {
    setLoading(true);
    try {
      const res = await getMyReports();
      setMyReports(res.reports || []);
    } catch {
      toast.error("Failed to load your reports");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      if (activeTab === "community") {
        try {
          const res = await getCommunityReports({
            q: searchQ || undefined,
            scamType: typeFilter !== "all" ? typeFilter : undefined,
            status: statusFilter !== "all" ? statusFilter : undefined,
          });
          if (active) setCommunityReports(res.reports || []);
        } catch {
          if (active) toast.error("Failed to load community reports");
        } finally {
          if (active) setLoading(false);
        }
      } else if (activeTab === "mine") {
        try {
          const res = await getMyReports();
          if (active) setMyReports(res.reports || []);
        } catch {
          if (active) toast.error("Failed to load your reports");
        } finally {
          if (active) setLoading(false);
        }
      }
    })();
    return () => { active = false; };
  }, [activeTab, searchQ, typeFilter, statusFilter]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!formData.description || formData.description.trim().length < 15) {
      toast.error("Please provide at least 15 characters describing the incident.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await submitScamReport(formData);
      toast.success(res.message || "Report submitted");
      setFormData({
        scanId: null,
        scamType: "job",
        companyName: "",
        recruiterInfo: "",
        description: "",
        evidence: "",
      });
      setActiveTab("mine");
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to submit report");
    } finally {
      setSubmitting(false);
    }
  };

  const handleMarkResolved = async (id) => {
    try {
      await updateReportStatus(id, "Resolved");
      setMyReports((prev) => prev.map((r) => (r.id === id ? { ...r, status: "Resolved" } : r)));
      toast.success("Report marked as Resolved");
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to update report");
    }
  };

  const getStatusBadge = (status) => {
    if (status === "Confirmed") return "bg-rose-500/15 text-rose-300 border-rose-500/30";
    if (status === "Resolved") return "bg-emerald-500/15 text-emerald-300 border-emerald-500/30";
    if (status === "Under Review") return "bg-sky-500/15 text-sky-300 border-sky-500/30";
    return "bg-amber-500/15 text-amber-300 border-amber-500/30";
  };

  return (
    <div className="min-h-screen bg-[#0A0F18] text-slate-100">
      <Navbar />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-slate-800 pb-5">
          <div>
            <h1 className="text-2xl font-semibold text-slate-100">Community Reports</h1>
            <p className="text-sm text-slate-400 mt-0.5">
              Browse community-submitted scam intelligence or report suspicious jobs, URLs, phones, emails, and payment demands.
            </p>
          </div>

          <div className="flex gap-1 bg-[#0F172A] p-1 rounded-md border border-slate-800 self-start">
            {[
              { id: "community", label: "Community Feed" },
              { id: "submit", label: "Submit Report" },
              { id: "mine", label: "My Reports" },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setActiveTab(t.id)}
                className={`px-3 py-1.5 rounded text-xs font-medium cursor-pointer transition-colors ${
                  activeTab === t.id ? "bg-slate-800 text-white" : "text-slate-400 hover:text-slate-200"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>

        {/* COMMUNITY FEED */}
        {activeTab === "community" && (
          <div className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQ}
                  onChange={(e) => setSearchQ(e.target.value)}
                  placeholder="Search company, email, URL, phone, or description..."
                  className="w-full pl-9 pr-3 py-2 rounded-md bg-[#0F172A] border border-slate-800 text-sm text-slate-100 focus:border-emerald-500 outline-none"
                />
              </div>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-3 py-2 rounded-md bg-[#0F172A] border border-slate-800 text-xs text-slate-200 outline-none"
              >
                <option value="all">All Types</option>
                <option value="job">Fake Job</option>
                <option value="url">Malicious URL</option>
                <option value="message">Phishing Message</option>
                <option value="payment">Payment Request</option>
                <option value="recruiter">Fake Recruiter</option>
              </select>

              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
                className="px-3 py-2 rounded-md bg-[#0F172A] border border-slate-800 text-xs text-slate-200 outline-none"
              >
                <option value="all">All Statuses</option>
                <option value="Pending">Pending (Unverified)</option>
                <option value="Under Review">Under Review</option>
                <option value="Confirmed">Confirmed Fraud</option>
                <option value="Resolved">Resolved</option>
              </select>
            </div>

            {loading ? (
              <LoadingSpinner message="Loading community reports..." />
            ) : communityReports.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-12 text-center space-y-2">
                <Flag className="w-8 h-8 text-slate-500 mx-auto" />
                <p className="text-sm font-medium text-slate-200">No community reports found</p>
                <p className="text-xs text-slate-400">
                  Be the first to report a suspicious job, recruiter, or link.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                {communityReports.map((r) => (
                  <div key={r.id} className="p-5 rounded-lg border border-slate-800 bg-[#0F172A] space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-xs font-mono uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                          {r.scam_type}
                        </span>
                        <span className={`text-xs font-medium px-2.5 py-0.5 rounded border ${getStatusBadge(r.status)}`}>
                          {r.verification_label || r.status}
                        </span>
                        {r.company_name && (
                          <span className="text-sm font-medium text-slate-100">{r.company_name}</span>
                        )}
                      </div>
                      <span className="text-xs text-slate-500 flex items-center gap-1">
                        <Clock className="w-3 h-3" />
                        {new Date(r.created_at).toLocaleDateString()}
                      </span>
                    </div>

                    {r.recruiter_info && (
                      <p className="text-xs font-mono text-amber-300">Target: {r.recruiter_info}</p>
                    )}
                    <p className="text-sm text-slate-300">{r.description}</p>
                    {r.evidence && (
                      <p className="text-xs text-slate-400 bg-[#0A0F18] p-2.5 rounded border border-slate-800 font-mono">
                        Evidence: {r.evidence}
                      </p>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* SUBMIT REPORT */}
        {activeTab === "submit" && (
          <form onSubmit={handleSubmit} className="p-6 rounded-lg border border-slate-800 bg-[#0F172A] space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Scam Category *</label>
                <select
                  value={formData.scamType}
                  onChange={(e) => setFormData({ ...formData, scamType: e.target.value })}
                  className="w-full px-3 py-2 rounded-md bg-[#0A0F18] border border-slate-800 text-sm text-slate-100 outline-none"
                >
                  <option value="job">Fake Job Posting</option>
                  <option value="url">Suspicious Website / URL</option>
                  <option value="message">Phishing Message / SMS / WhatsApp</option>
                  <option value="payment">Upfront Payment Request</option>
                  <option value="recruiter">Fake Recruiter Email / Phone</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-300">Company / Entity Name</label>
                <input
                  type="text"
                  value={formData.companyName}
                  onChange={(e) => setFormData({ ...formData, companyName: e.target.value })}
                  placeholder="e.g. Alleged company name"
                  className="w-full px-3 py-2 rounded-md bg-[#0A0F18] border border-slate-800 text-sm text-slate-100 outline-none"
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">
                Suspicious URL, Email, or Phone Number
              </label>
              <input
                type="text"
                value={formData.recruiterInfo}
                onChange={(e) => setFormData({ ...formData, recruiterInfo: e.target.value })}
                placeholder="e.g. https://fake-careers.xyz or scammer@gmail.com or +91-..."
                className="w-full px-3 py-2 rounded-md bg-[#0A0F18] border border-slate-800 text-sm text-slate-100 outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Description *</label>
              <textarea
                required
                rows={4}
                value={formData.description}
                onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                placeholder="Describe what happened (at least 15 characters)..."
                className="w-full p-3 rounded-md bg-[#0A0F18] border border-slate-800 text-sm text-slate-100 outline-none resize-y"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Supporting Evidence (Optional)</label>
              <textarea
                rows={3}
                value={formData.evidence}
                onChange={(e) => setFormData({ ...formData, evidence: e.target.value })}
                placeholder="Paste payment instructions, message excerpts, or additional URLs..."
                className="w-full p-3 rounded-md bg-[#0A0F18] border border-slate-800 text-sm text-slate-100 outline-none resize-y"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                {submitting ? "Submitting..." : "Submit Report"}
              </button>
            </div>
          </form>
        )}

        {/* MY REPORTS */}
        {activeTab === "mine" && (
          <div className="space-y-3">
            {loading ? (
              <LoadingSpinner message="Loading your reports..." />
            ) : myReports.length === 0 ? (
              <div className="rounded-lg border border-slate-800 bg-[#0F172A] p-12 text-center text-sm text-slate-400">
                You have not submitted any scam reports yet.
              </div>
            ) : (
              myReports.map((r) => (
                <div key={r.id} className="p-5 rounded-lg border border-slate-800 bg-[#0F172A] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-mono uppercase px-2 py-0.5 rounded bg-slate-800 text-slate-300">
                        {r.scam_type}
                      </span>
                      <span className={`text-xs font-medium px-2 py-0.5 rounded border ${getStatusBadge(r.status)}`}>
                        {r.status}
                      </span>
                      {r.company_name && <span className="text-sm font-medium text-slate-100">{r.company_name}</span>}
                    </div>
                    <p className="text-sm text-slate-300">{r.description}</p>
                    <p className="text-xs text-slate-500">Submitted {new Date(r.created_at).toLocaleString()}</p>
                  </div>

                  {r.status !== "Resolved" && r.status !== "Confirmed" && (
                    <button
                      type="button"
                      onClick={() => handleMarkResolved(r.id)}
                      className="px-3 py-1.5 rounded-md border border-emerald-500/30 bg-emerald-500/10 hover:bg-emerald-500/20 text-xs text-emerald-300 flex items-center gap-1.5 cursor-pointer self-start sm:self-center flex-shrink-0"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      Mark Resolved
                    </button>
                  )}
                </div>
              ))
            )}
          </div>
        )}
      </main>
    </div>
  );
}
