import { useState, useEffect, useRef } from "react";
import { useNavigate, useLocation } from "react-router-dom";
import {
  Shield,
  Flag,
  Settings,
  LogOut,
  ChevronDown,
  Menu,
  X,
  BarChart3,
  ScanSearch,
  History,
  Building2,
  Bot,
  ShieldAlert,
} from "lucide-react";
import { getUserProfile } from "../services/authService";

function Navbar() {
  const navigate = useNavigate();
  const location = useLocation();
  const [user, setUser] = useState(null);
  const [showDropdown, setShowDropdown] = useState(false);
  const [showMobileMenu, setShowMobileMenu] = useState(false);
  const dropdownRef = useRef(null);

  const token = localStorage.getItem("token");
  const isAuthenticated = !!token && !!user;

  useEffect(() => {
    const loadUser = async () => {
      if (!token) {
        setUser(null);
        return;
      }
      try {
        const response = await getUserProfile();
        setUser(response.user);
      } catch {
        localStorage.removeItem("token");
        setUser(null);
      }
    };
    loadUser();
  }, [token, location.pathname]);

  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setShowDropdown(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("token");
    setUser(null);
    setShowDropdown(false);
    setShowMobileMenu(false);
    navigate("/auth");
  };

  const navLinks = isAuthenticated
    ? [
        { path: "/dashboard", label: "Overview", icon: BarChart3 },
        { path: "/scanner", label: "Scan", icon: ScanSearch },
        { path: "/history", label: "Scan History", icon: History },
        { path: "/company-verification", label: "Company Verification", icon: Building2 },
        { path: "/report-scam", label: "Community Reports", icon: Flag },
        { path: "/assistant", label: "Security Assistant", icon: Bot },
        { path: "/settings", label: "Settings", icon: Settings },
      ]
    : [
        { path: "/", label: "Home" },
        { path: "/safety-center", label: "Safety Center" },
      ];

  return (
    <header className="sticky top-0 z-50 bg-[#0A0F18]/95 backdrop-blur border-b border-slate-800">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        {/* Brand */}
        <button
          type="button"
          onClick={() => navigate(isAuthenticated ? "/dashboard" : "/")}
          className="flex items-center gap-2.5 text-left cursor-pointer focus:outline-none"
        >
          <div className="w-7 h-7 rounded-md bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center">
            <Shield className="w-4 h-4 text-emerald-400" strokeWidth={2.2} />
          </div>
          <span className="font-semibold text-[15px] tracking-tight text-slate-100">
            ScamShield
          </span>
        </button>

        {/* Desktop Nav */}
        <nav className="hidden lg:flex items-center gap-1">
          {navLinks.map((link) => {
            const isActive = location.pathname === link.path;
            const Icon = link.icon;
            return (
              <button
                key={link.path}
                type="button"
                onClick={() => navigate(link.path)}
                className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                  isActive
                    ? "bg-slate-800 text-white"
                    : "text-slate-400 hover:text-slate-100 hover:bg-slate-800/50"
                }`}
              >
                {Icon && <Icon className="w-3.5 h-3.5" />}
                <span>{link.label}</span>
              </button>
            );
          })}
          {isAuthenticated && user?.role === "admin" && (
            <button
              type="button"
              onClick={() => navigate("/admin")}
              className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer ${
                location.pathname === "/admin"
                  ? "bg-rose-500/20 text-rose-300 border border-rose-500/30"
                  : "text-rose-400 hover:bg-rose-500/10"
              }`}
            >
              <ShieldAlert className="w-3.5 h-3.5" />
              <span>Admin</span>
            </button>
          )}
        </nav>

        {/* Right Controls */}
        <div className="flex items-center gap-2">
          {isAuthenticated ? (
            <div className="relative hidden sm:block" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => setShowDropdown(!showDropdown)}
                className="flex items-center gap-2 px-2.5 py-1.5 rounded-md border border-slate-800 bg-slate-900 hover:border-slate-700 transition-colors cursor-pointer"
              >
                <div className="w-5 h-5 rounded bg-emerald-500/20 text-emerald-300 flex items-center justify-center text-[11px] font-semibold">
                  {user?.name?.charAt(0)?.toUpperCase() || "U"}
                </div>
                <span className="text-xs text-slate-200 max-w-[110px] truncate">
                  {user?.name || "User"}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-slate-400" />
              </button>

              {showDropdown && (
                <div className="absolute right-0 mt-1.5 w-52 rounded-md border border-slate-800 bg-[#0F172A] shadow-lg py-1 z-50">
                  <div className="px-3 py-2 border-b border-slate-800">
                    <p className="text-xs font-medium text-slate-200 truncate">{user?.name}</p>
                    <p className="text-[11px] text-slate-400 truncate">{user?.email}</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setShowDropdown(false);
                      navigate("/safety-center");
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    Safety Center
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setShowDropdown(false);
                      navigate("/settings");
                    }}
                    className="w-full text-left px-3 py-2 text-xs text-slate-300 hover:bg-slate-800 cursor-pointer"
                  >
                    Settings
                  </button>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="w-full text-left px-3 py-2 text-xs text-rose-400 hover:bg-slate-800 flex items-center gap-2 cursor-pointer"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Sign out
                  </button>
                </div>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => navigate("/auth")}
              className="px-3.5 py-1.5 rounded-md bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors cursor-pointer"
            >
              Sign In
            </button>
          )}

          {/* Mobile Menu Toggle */}
          <button
            type="button"
            onClick={() => setShowMobileMenu(!showMobileMenu)}
            className="lg:hidden p-1.5 rounded-md border border-slate-800 text-slate-300 hover:bg-slate-800 cursor-pointer"
            aria-label="Toggle navigation"
          >
            {showMobileMenu ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Mobile Nav Drawer */}
      {showMobileMenu && (
        <div className="lg:hidden border-t border-slate-800 bg-[#0A0F18] px-4 py-3 space-y-1">
          {navLinks.map((link) => {
            const isActive = location.pathname === link.path;
            const Icon = link.icon;
            return (
              <button
                key={link.path}
                type="button"
                onClick={() => {
                  setShowMobileMenu(false);
                  navigate(link.path);
                }}
                className={`w-full flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium cursor-pointer ${
                  isActive ? "bg-slate-800 text-white" : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-100"
                }`}
              >
                {Icon && <Icon className="w-3.5 h-3.5" />}
                <span>{link.label}</span>
              </button>
            );
          })}
          {isAuthenticated && (
            <button
              type="button"
              onClick={handleLogout}
              className="w-full flex items-center gap-2 px-3 py-2 rounded-md text-xs font-medium text-rose-400 hover:bg-slate-800/50 cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign out</span>
            </button>
          )}
        </div>
      )}
    </header>
  );
}

export default Navbar;
