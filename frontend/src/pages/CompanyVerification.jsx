import { useState } from "react";
import { Building2, CheckCircle2, AlertTriangle, Info, Clock, Search } from "lucide-react";
import toast from "react-hot-toast";

import Navbar from "../components/Navbar";
import { verifyCompany } from "../services/companyVerificationService";

export default function CompanyVerification() {
  const [form, setForm] = useState({
    companyName: "",
    website: "",
    recruiterEmail: "",
    cin: "",
  });
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!form.companyName.trim() && !form.website.trim() && !form.cin.trim()) {
      toast.error("Provide at least a company name, website, or CIN.");
      return;
    }

    setLoading(true);
    try {
      const res = await verifyCompany(form);
      setResult(res.verification);
      toast.success("Verification checks completed");
    } catch (error) {
      toast.error(error.response?.data?.message || "Verification failed");
    } finally {
      setLoading(false);
    }
  };

  const getStatusBadge = (status) => {
    if (status === "Verified Registry Match") return "bg-emerald-500/15 text-emerald-300 border-emerald-500/40";
    if (status === "Suspicious") return "bg-rose-500/15 text-rose-300 border-rose-500/40";
    if (status === "Caution Advised") return "bg-amber-500/15 text-amber-300 border-amber-500/40";
    return "bg-slate-800 text-slate-300 border-slate-700";
  };

  return (
    <div className="min-h-screen bg-[#0A0F18] text-slate-100">
      <Navbar />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="border-b border-slate-800 pb-5">
          <h1 className="text-2xl font-semibold text-slate-100">Company Verification</h1>
          <p className="text-sm text-slate-400 mt-1">
            Verify company websites, DNS/SSL infrastructure, domain age (RDAP), email domain consistency, and Indian MCA CIN format.
          </p>
        </div>

        <form onSubmit={handleSubmit} className="p-6 rounded-lg border border-slate-800 bg-[#0F172A] space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Company Name</label>
              <input
                type="text"
                value={form.companyName}
                onChange={(e) => setForm({ ...form, companyName: e.target.value })}
                placeholder="e.g. Infosys Limited"
                className="w-full px-3 py-2 rounded-md bg-[#0A0F18] border border-slate-800 text-sm text-slate-100 focus:border-emerald-500 outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Official Website / Domain</label>
              <input
                type="text"
                value={form.website}
                onChange={(e) => setForm({ ...form, website: e.target.value })}
                placeholder="e.g. https://www.infosys.com"
                className="w-full px-3 py-2 rounded-md bg-[#0A0F18] border border-slate-800 text-sm text-slate-100 focus:border-emerald-500 outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Recruiter Email (Optional)</label>
              <input
                type="email"
                value={form.recruiterEmail}
                onChange={(e) => setForm({ ...form, recruiterEmail: e.target.value })}
                placeholder="e.g. hr@infosys.com"
                className="w-full px-3 py-2 rounded-md bg-[#0A0F18] border border-slate-800 text-sm text-slate-100 focus:border-emerald-500 outline-none"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-medium text-slate-300">Indian MCA CIN (Optional)</label>
              <input
                type="text"
                value={form.cin}
                onChange={(e) => setForm({ ...form, cin: e.target.value })}
                placeholder="e.g. L85110KA1981PLC013115"
                className="w-full px-3 py-2 rounded-md bg-[#0A0F18] border border-slate-800 text-sm text-slate-100 font-mono focus:border-emerald-500 outline-none"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={loading}
              className="px-4 py-2 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-2 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              {loading ? "Running Live Checks..." : "Verify Company"}
            </button>
          </div>
        </form>

        {result && (
          <div className="rounded-lg border border-slate-800 bg-[#0F172A] overflow-hidden">
            <div className="p-6 border-b border-slate-800 bg-[#0B111E] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <Building2 className="w-5 h-5 text-slate-400" />
                  <h2 className="text-lg font-semibold text-slate-100">{result.companyName}</h2>
                  <span className={`text-xs font-medium px-2.5 py-0.5 rounded border ${getStatusBadge(result.status)}`}>
                    {result.status}
                  </span>
                </div>
                <p className="text-sm text-slate-400">{result.details}</p>
              </div>
              <div className="text-right flex-shrink-0">
                <div className="font-mono text-2xl font-bold text-slate-100">{result.riskScore}/100</div>
                <div className="text-[11px] text-slate-400 flex items-center justify-end gap-1">
                  <Clock className="w-3 h-3" />
                  {new Date(result.lastChecked).toLocaleString()}
                </div>
              </div>
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6 border-b border-slate-800">
              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Verified Technical Indicators ({result.verifiedIndicators?.length || 0})
                </h3>
                {result.verifiedIndicators?.length > 0 ? (
                  <div className="space-y-2">
                    {result.verifiedIndicators.map((ind, i) => (
                      <div key={i} className="p-3 rounded border border-emerald-500/20 bg-emerald-500/5 text-xs space-y-0.5">
                        <div className="flex items-center gap-1.5 text-emerald-300 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>{ind.source}</span>
                        </div>
                        <p className="text-slate-300">{ind.detail}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No positive technical indicators confirmed.</p>
                )}
              </div>

              <div className="space-y-2.5">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Suspicious Indicators ({result.suspiciousIndicators?.length || 0})
                </h3>
                {result.suspiciousIndicators?.length > 0 ? (
                  <div className="space-y-2">
                    {result.suspiciousIndicators.map((ind, i) => (
                      <div key={i} className="p-3 rounded border border-rose-500/20 bg-rose-500/5 text-xs space-y-0.5">
                        <div className="flex items-center justify-between text-rose-300 font-medium">
                          <span className="flex items-center gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5" />
                            {ind.source}
                          </span>
                          <span>{ind.severity}</span>
                        </div>
                        <p className="text-slate-300">{ind.detail}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <p className="text-xs text-slate-500">No suspicious indicators flagged.</p>
                )}
              </div>
            </div>

            <div className="p-6 grid grid-cols-1 md:grid-cols-2 gap-6">
              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Unavailable / Manual Checks
                </h3>
                {result.unavailableChecks?.length > 0 ? (
                  <ul className="space-y-1.5 text-xs text-slate-400">
                    {result.unavailableChecks.map((u, i) => (
                      <li key={i}>
                        <strong className="text-slate-300">{u.source}:</strong> {u.reason}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-slate-500">All automated checks completed.</p>
                )}
              </div>

              <div className="space-y-2">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Info className="w-3.5 h-3.5" />
                  Verification Limitations
                </h3>
                <ul className="space-y-1.5 text-xs text-slate-400">
                  {(result.limitations || []).map((l, i) => (
                    <li key={i}>{l}</li>
                  ))}
                  {result.cin?.validFormat && (
                    <li>
                      Verify MCA21 Master Data directly at{" "}
                      <a
                        href={result.cin.mcaPortalUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-emerald-400 underline"
                      >
                        mca.gov.in
                      </a>
                      .
                    </li>
                  )}
                </ul>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
