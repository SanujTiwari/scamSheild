import { useState, useEffect } from "react";
import { User, ShieldCheck, LogOut } from "lucide-react";
import { useNavigate } from "react-router-dom";
import toast from "react-hot-toast";

import Navbar from "../components/Navbar";
import LoadingSpinner from "../components/LoadingSpinner";
import { getUserProfile } from "../services/authService";

export default function Settings() {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    const loadProfile = async () => {
      try {
        const res = await getUserProfile();
        setUser(res.user);
      } catch {
        toast.error("Failed to load account settings");
      } finally {
        setLoading(false);
      }
    };
    loadProfile();
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("token");
    toast.success("Signed out");
    navigate("/auth");
  };

  return (
    <div className="min-h-screen bg-[#0A0F18] text-slate-100">
      <Navbar />

      <main className="max-w-3xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="border-b border-slate-800 pb-5">
          <h1 className="text-2xl font-semibold text-slate-100">Settings</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Manage your ScamShield account profile and active session.
          </p>
        </div>

        {loading ? (
          <LoadingSpinner message="Loading profile..." />
        ) : (
          <div className="space-y-4">
            <div className="p-6 rounded-lg border border-slate-800 bg-[#0F172A] space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-md bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-300 font-semibold">
                  <User className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-base font-medium text-slate-100">{user?.name}</h2>
                  <p className="text-xs text-slate-400">{user?.email}</p>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-800 text-xs">
                <div>
                  <span className="text-slate-400 block">Account Role</span>
                  <span className="text-slate-200 font-mono uppercase">{user?.role || "user"}</span>
                </div>
                <div>
                  <span className="text-slate-400 block">Member Since</span>
                  <span className="text-slate-200">
                    {user?.created_at ? new Date(user.created_at).toLocaleDateString() : "N/A"}
                  </span>
                </div>
              </div>
            </div>

            <div className="p-6 rounded-lg border border-slate-800 bg-[#0F172A] flex items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <ShieldCheck className="w-5 h-5 text-emerald-400 flex-shrink-0 mt-0.5" />
                <div>
                  <h3 className="text-sm font-medium text-slate-100">Session Security</h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Authenticated via JWT. All threat intelligence API keys remain strictly on the backend.
                  </p>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLogout}
                className="px-3.5 py-2 rounded-md border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-xs font-medium text-rose-300 flex items-center gap-1.5 cursor-pointer flex-shrink-0"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
