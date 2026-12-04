import { BrowserRouter, Routes, Route, Navigate } from "react-router-dom";
import { Toaster } from "react-hot-toast";

import Landing from "./pages/Landing";
import Auth from "./pages/Auth";
import Dashboard from "./pages/Dashboard";
import AnalyzeJob from "./pages/AnalyzeJob";
import Scanner from "./pages/Scanner";
import History from "./pages/History";
import CompanyVerification from "./pages/CompanyVerification";
import ReportScam from "./pages/ReportScam";
import SecurityAssistant from "./pages/SecurityAssistant";
import Settings from "./pages/Settings";
import AdminDashboard from "./pages/AdminDashboard";
import SafetyCenter from "./pages/SafetyCenter";
import ResumeMatch from "./pages/ResumeMatch";
import ProtectedRoute from "./components/ProtectedRoute";

function App() {
  return (
    <BrowserRouter>
      <Toaster
        position="top-right"
        toastOptions={{
          duration: 3000,
          style: {
            borderRadius: "8px",
            background: "#0F172A",
            color: "#F1F5F9",
            border: "1px solid #1E293B",
            fontSize: "13px",
          },
        }}
      />
      <Routes>
        {/* Public Routes */}
        <Route path="/" element={<Landing />} />
        <Route path="/safety-center" element={<SafetyCenter />} />
        <Route path="/auth" element={<Auth />} />
        <Route path="/login" element={<Navigate to="/auth" />} />
        <Route path="/register" element={<Navigate to="/auth" />} />

        {/* Protected Routes */}
        <Route path="/dashboard" element={<ProtectedRoute><Dashboard /></ProtectedRoute>} />
        <Route path="/analyze" element={<ProtectedRoute><AnalyzeJob /></ProtectedRoute>} />
        <Route path="/scanner" element={<ProtectedRoute><Scanner /></ProtectedRoute>} />
        <Route path="/history" element={<ProtectedRoute><History /></ProtectedRoute>} />
        <Route path="/company-verification" element={<ProtectedRoute><CompanyVerification /></ProtectedRoute>} />
        <Route path="/report-scam" element={<ProtectedRoute><ReportScam /></ProtectedRoute>} />
        <Route path="/assistant" element={<ProtectedRoute><SecurityAssistant /></ProtectedRoute>} />
        <Route path="/settings" element={<ProtectedRoute><Settings /></ProtectedRoute>} />
        <Route path="/admin" element={<ProtectedRoute><AdminDashboard /></ProtectedRoute>} />
        <Route path="/resume-match" element={<ProtectedRoute><ResumeMatch /></ProtectedRoute>} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
