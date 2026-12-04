import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export const generateAnalysisPDF = (scan) => {
  const doc = new jsPDF();
  const pageWidth = doc.internal.pageSize.getWidth();

  const scanId = scan.id ?? "N/A";
  const scanType = (scan.scan_type || scan.scanType || "job").toUpperCase();
  const score = scan.risk_score !== undefined ? scan.risk_score : scan.riskScore || 0;
  const riskLevel = scan.risk_level || scan.riskLevel || "Low Risk";
  const createdAt = scan.created_at ? new Date(scan.created_at).toLocaleString() : new Date().toLocaleString();
  const inputData = scan.input_data || {};
  const factors = scan.risk_factors || scan.riskFactors || [];
  const breakdown = scan.calculationBreakdown || scan.metadata?.calculationBreakdown || null;
  const sources = scan.sources || scan.metadata?.sources || ["ScamShield Rule Engine"];
  const recommendations = scan.recommendations || scan.metadata?.recommendations || [];
  const explanation = scan.ai_explanation || scan.aiExplanation || "";

  // Header
  doc.setFillColor(15, 23, 42);
  doc.rect(0, 0, pageWidth, 36, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(20);
  doc.setFont("helvetica", "bold");
  doc.text("ScamShield", 14, 17);
  doc.setFontSize(10);
  doc.setFont("helvetica", "normal");
  doc.text("Threat & Fraud Analysis Report", 14, 25);
  doc.text(`Scan ID: #${scanId}  |  Generated: ${new Date().toLocaleString()}`, 14, 31);

  let y = 46;

  // Risk Classification Badge + Score
  const riskColor =
    score >= 75 ? [244, 63, 94] : score >= 50 ? [249, 115, 22] : score >= 25 ? [245, 158, 11] : [16, 185, 129];
  doc.setFillColor(...riskColor);
  doc.roundedRect(14, y, 56, 11, 2, 2, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(10);
  doc.setFont("helvetica", "bold");
  doc.text(riskLevel, 42, y + 7.5, { align: "center" });

  doc.setTextColor(15, 23, 42);
  doc.setFontSize(13);
  doc.text(`Risk Score: ${score}/100`, 76, y + 7.5);
  y += 18;

  // Scan Metadata Table
  const inputSummaryRows = [
    ["Scan ID", `#${scanId}`],
    ["Input Category", scanType],
    ["Date & Time", createdAt],
  ];

  Object.entries(inputData).forEach(([k, v]) => {
    if (v !== undefined && v !== null && String(v).trim() !== "") {
      inputSummaryRows.push([k, String(v).slice(0, 300)]);
    }
  });

  autoTable(doc, {
    startY: y,
    theme: "grid",
    headStyles: { fillColor: [15, 23, 42], fontSize: 10 },
    bodyStyles: { fontSize: 9 },
    columnStyles: { 0: { fontStyle: "bold", cellWidth: 42 } },
    head: [["Field", "Value"]],
    body: inputSummaryRows,
  });

  y = doc.lastAutoTable.finalY + 10;

  // Analysis Summary
  if (explanation) {
    doc.setFontSize(12);
    doc.setFont("helvetica", "bold");
    doc.setTextColor(15, 23, 42);
    doc.text("Analysis Summary", 14, y);
    y += 5;
    doc.setFontSize(9.5);
    doc.setFont("helvetica", "normal");
    doc.setTextColor(51, 65, 85);
    const lines = doc.splitTextToSize(explanation, pageWidth - 28);
    doc.text(lines, 14, y);
    y += lines.length * 4.5 + 8;
  }

  // Detected Evidence Table
  if (factors.length > 0) {
    autoTable(doc, {
      startY: y,
      theme: "striped",
      headStyles: { fillColor: [225, 29, 72], fontSize: 9.5 },
      bodyStyles: { fontSize: 8.5 },
      head: [["Category", "Detected Indicator", "Severity", "Weight"]],
      body: factors.map((f) => [
        f.category || "General",
        f.reason || "",
        f.severity || "Medium",
        `+${f.score ?? 0}`,
      ]),
    });
    y = doc.lastAutoTable.finalY + 10;
  }

  // Calculation Breakdown
  if (breakdown) {
    autoTable(doc, {
      startY: y,
      theme: "grid",
      headStyles: { fillColor: [30, 41, 59], fontSize: 9.5 },
      bodyStyles: { fontSize: 9 },
      head: [["Calculation Metric", "Value"]],
      body: [
        ["Raw Indicator Sum", String(breakdown.rawScore ?? 0)],
        ["Deduplicated Rule Score", String(breakdown.deduplicatedScore ?? 0)],
        ["Normalized Rule Score", String(breakdown.normalizedScore ?? score)],
        ["Final Hybrid Score", `${score}/100`],
      ],
    });
    y = doc.lastAutoTable.finalY + 10;
  }

  // Intelligence Sources
  autoTable(doc, {
    startY: y,
    theme: "grid",
    headStyles: { fillColor: [30, 41, 59], fontSize: 9.5 },
    bodyStyles: { fontSize: 9 },
    head: [["Intelligence Sources Checked"]],
    body: sources.map((s) => [s]),
  });
  y = doc.lastAutoTable.finalY + 10;

  // Recommended Actions
  if (recommendations.length > 0) {
    autoTable(doc, {
      startY: y,
      theme: "grid",
      headStyles: { fillColor: [16, 185, 129], fontSize: 9.5 },
      bodyStyles: { fontSize: 9 },
      head: [["Recommended Actions"]],
      body: recommendations.map((r) => [r]),
    });
  }

  doc.save(`ScamShield-Report-${scanType}-${scanId}.pdf`);
};
