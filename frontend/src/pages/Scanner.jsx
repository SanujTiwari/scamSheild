import { useState } from "react";
import { useLocation } from "react-router-dom";

import Navbar from "../components/Navbar";
import ScannerForm from "../components/ScannerForm";
import RiskCard from "../components/RiskCard";

export default function Scanner() {
  const location = useLocation();
  const [scanResult, setScanResult] = useState(null);
  const initialScanText = location.state?.initialScan || "";

  const handleScanSubmit = (_scanType, response) => {
    if (response && response.scan) {
      setScanResult(response.scan);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0F18] text-slate-100">
      <Navbar />

      <main className="max-w-5xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="border-b border-slate-800 pb-5">
          <h1 className="text-2xl font-semibold text-slate-100">Threat & Scam Scanner</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            Select a scanner category to run deterministic rules, external threat intelligence, and grounded AI inspection.
          </p>
        </div>

        <ScannerForm
          onSubmit={handleScanSubmit}
          initialScanText={initialScanText}
        />

        {scanResult && (
          <div className="mt-6">
            <RiskCard
              scan={scanResult}
              onReset={() => setScanResult(null)}
            />
          </div>
        )}
      </main>
    </div>
  );
}
