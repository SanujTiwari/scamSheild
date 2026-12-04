/**
 * ScamShield Scan Controller V3
 * Hybrid Detection: Deterministic Risk Engine + External Threat Intelligence + Grounded Gemini AI
 */

const pool = require("../config/db");
const {
  analyzeJob,
  analyzeMessage,
  analyzePayment,
  analyzeRecruiter,
  analyzeUrl,
  getRiskLevel,
} = require("../services/riskEngine");
const { generateExplanation, analyzeWithAI } = require("../services/aiService");
const { gatherUrlIntelligence } = require("../services/urlIntelligenceService");

// ═══════════════════════════════════════════════
// Hybrid Score Combination Engine
// ═══════════════════════════════════════════════

const combineScores = (ruleResult, aiResult, intelResult) => {
  const aiAvailable = !!(aiResult && aiResult.available);
  const intelAvailable = !!(intelResult && intelResult.score !== undefined && intelResult.sources && intelResult.sources.length > 0);
  const confirmedMalicious = !!(intelResult && intelResult.confirmedMalicious);

  let ruleWeight, aiWeight, intelWeight;

  if (aiAvailable && intelAvailable) {
    ruleWeight = 0.55;
    aiWeight = 0.20;
    intelWeight = 0.25;
  } else if (aiAvailable && !intelAvailable) {
    ruleWeight = 0.75;
    aiWeight = 0.25;
    intelWeight = 0;
  } else if (!aiAvailable && intelAvailable) {
    ruleWeight = 0.65;
    aiWeight = 0;
    intelWeight = 0.35;
  } else {
    ruleWeight = 1.0;
    aiWeight = 0;
    intelWeight = 0;
  }

  const ruleScore = ruleResult.score || 0;
  const aiScore = aiAvailable ? (aiResult.riskScore || 0) : 0;
  const intelScore = intelAvailable ? (intelResult.score || 0) : 0;

  let combinedScore = Math.round(
    ruleScore * ruleWeight +
    aiScore * aiWeight +
    intelScore * intelWeight
  );

  // Confirmed malicious URL/domain match from Safe Browsing / URLhaus / OpenPhish / VirusTotal (>=5 engines)
  // must NEVER be diluted below Critical Risk (85+)
  if (confirmedMalicious) {
    combinedScore = Math.max(combinedScore, 85);
  }

  const finalScore = Math.max(0, Math.min(100, combinedScore));

  // Merge risk factors without duplicates
  const allFactors = [...(ruleResult.riskFactors || [])];

  if (aiAvailable && Array.isArray(aiResult.indicators)) {
    for (const indicator of aiResult.indicators) {
      const snippet = (indicator.finding || "").toLowerCase().substring(0, 28);
      const isDuplicate = allFactors.some(
        (f) => f.reason.toLowerCase().includes(snippet)
      );
      if (!isDuplicate && indicator.finding) {
        allFactors.push({
          category: indicator.category || "AI Analysis",
          reason: `[AI] ${indicator.finding}`,
          score: Math.round((aiScore * aiWeight) / Math.max(aiResult.indicators.length, 1)),
          severity: indicator.severity || "Medium",
          source: "Gemini AI",
        });
      }
    }
  }

  if (intelAvailable && Array.isArray(intelResult.findings)) {
    for (const finding of intelResult.findings) {
      allFactors.push({
        category: finding.source === "WHOIS / RDAP" ? "Company Risk" : "Threat Intelligence",
        reason: `[${finding.source}] ${finding.finding}`,
        score: finding.weight || Math.round((intelScore * intelWeight) / Math.max(intelResult.findings.length, 1)),
        severity: finding.severity || "Medium",
        source: finding.source,
      });
    }
  }

  // Combined confidence
  let confidenceFactors = 0.50 * (ruleResult.confidence || 0.5);
  let confidenceTotal = 0.50;
  if (aiAvailable) {
    confidenceTotal += 0.25;
    confidenceFactors += 0.25 * 0.85;
  }
  if (intelAvailable) {
    confidenceTotal += 0.25;
    confidenceFactors += 0.25 * Math.min(1, intelResult.sources.length / 5);
  }
  const confidence = Math.round((confidenceFactors / confidenceTotal) * 100) / 100;

  // Sources & unavailable checks
  const sources = ["ScamShield Rule Engine"];
  if (aiAvailable) sources.push("Gemini AI Analysis");
  if (intelAvailable) {
    for (const src of intelResult.sources) {
      sources.push(src);
    }
  }

  const unavailableChecks = [];
  if (!aiAvailable) {
    unavailableChecks.push({ source: "Gemini AI Analysis", reason: aiResult?.reason || "Not configured or unavailable" });
  }
  if (intelResult?.unavailableChecks) {
    unavailableChecks.push(...intelResult.unavailableChecks);
  }

  const recommendations = [...(ruleResult.recommendations || [])];
  if (confirmedMalicious && !recommendations.some((r) => r.includes("threat intelligence"))) {
    recommendations.unshift("This URL was flagged by external threat intelligence. Do not visit or enter any credentials.");
  }

  return {
    score: finalScore,
    riskLevel: getRiskLevel(finalScore),
    confirmedMalicious,
    riskFactors: allFactors,
    confidence,
    evidenceCoverage: ruleResult.evidenceCoverage || null,
    calculationBreakdown: {
      ...(ruleResult.calculationBreakdown || {}),
      hybridWeights: { ruleScore, ruleWeight, aiScore: aiAvailable ? aiScore : null, aiWeight, intelScore: intelAvailable ? intelScore : null, intelWeight },
      confirmedMaliciousOverride: confirmedMalicious,
      finalScore,
    },
    scoreBreakdown: {
      ruleScore,
      ruleWeight,
      aiScore: aiAvailable ? aiScore : null,
      aiWeight: aiAvailable ? aiWeight : 0,
      intelScore: intelAvailable ? intelScore : null,
      intelWeight: intelAvailable ? intelWeight : 0,
    },
    sources,
    checkedSources: intelResult?.checkedSources || [],
    unavailableChecks,
    reasons: allFactors.map((f) => f.reason),
    recommendations,
    aiSummary: aiAvailable ? aiResult.summary : null,
    threatIntelligence: intelAvailable
      ? {
          domain: intelResult.domain,
          lastChecked: intelResult.lastChecked,
          confirmedMalicious,
          findings: intelResult.findings,
          checkedSources: intelResult.checkedSources,
          unavailableChecks: intelResult.unavailableChecks,
          rawResults: intelResult.rawResults,
        }
      : null,
  };
};

// ═══════════════════════════════════════════════
// Persist Scan Record & Metadata
// ═══════════════════════════════════════════════

const saveScanRecord = async (userId, scanType, inputData, result) => {
  const summaryMap = {
    job: `${inputData.title || ""} at ${inputData.companyName || ""} — ${inputData.description || ""}`,
    message: `[${inputData.platform || "Message"}] ${inputData.message || ""}`,
    payment: `Amount: ${inputData.amount || "N/A"}, Method: ${inputData.method || "N/A"} — ${inputData.requestText || inputData.reason || ""}`,
    recruiter: `Name: ${inputData.name || "N/A"}, Email: ${inputData.email || "N/A"}, Company: ${inputData.company || "N/A"}`,
    url: inputData.url || "",
  };

  let aiExplanation = "";
  try {
    aiExplanation = await generateExplanation(
      { scanType, summary: summaryMap[scanType] || JSON.stringify(inputData) },
      result
    );
  } catch (err) {
    console.error("AI Explanation error:", err.message);
    aiExplanation = `This ${scanType} scan yielded a risk score of ${result.score}/100 (${result.riskLevel}).`;
  }

  const metadata = {
    confidence: result.confidence,
    evidenceCoverage: result.evidenceCoverage,
    calculationBreakdown: result.calculationBreakdown,
    scoreBreakdown: result.scoreBreakdown,
    sources: result.sources,
    checkedSources: result.checkedSources,
    unavailableChecks: result.unavailableChecks,
    recommendations: result.recommendations,
    aiSummary: result.aiSummary,
    confirmedMalicious: result.confirmedMalicious,
    threatIntelligence: result.threatIntelligence,
  };

  const scanQuery = await pool.query(
    `INSERT INTO scans (user_id, scan_type, input_data, risk_score, risk_level, ai_explanation, metadata)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     RETURNING *`,
    [
      userId,
      scanType,
      JSON.stringify(inputData),
      result.score,
      result.riskLevel,
      aiExplanation,
      JSON.stringify(metadata),
    ]
  );

  const savedScan = scanQuery.rows[0];

  if (result.riskFactors && result.riskFactors.length > 0) {
    for (const factor of result.riskFactors) {
      await pool.query(
        `INSERT INTO risk_factors (scan_id, category, reason, score, severity)
         VALUES ($1, $2, $3, $4, $5)`,
        [savedScan.id, factor.category, factor.reason, factor.score || 0, factor.severity || "Medium"]
      );
    }
  }

  return {
    ...savedScan,
    riskFactors: result.riskFactors || [],
    recommendations: result.recommendations || [],
    confidence: result.confidence,
    evidenceCoverage: result.evidenceCoverage,
    calculationBreakdown: result.calculationBreakdown,
    sources: result.sources,
    checkedSources: result.checkedSources,
    unavailableChecks: result.unavailableChecks,
    scoreBreakdown: result.scoreBreakdown,
    aiSummary: result.aiSummary,
    confirmedMalicious: result.confirmedMalicious,
    threatIntelligence: result.threatIntelligence,
  };
};

const hydrateScanRow = (row) => {
  const meta = row.metadata || {};
  return {
    ...row,
    confidence: meta.confidence ?? null,
    evidenceCoverage: meta.evidenceCoverage ?? null,
    calculationBreakdown: meta.calculationBreakdown ?? null,
    scoreBreakdown: meta.scoreBreakdown ?? null,
    sources: meta.sources ?? ["ScamShield Rule Engine"],
    checkedSources: meta.checkedSources ?? [],
    unavailableChecks: meta.unavailableChecks ?? [],
    recommendations: meta.recommendations ?? [],
    aiSummary: meta.aiSummary ?? null,
    confirmedMalicious: meta.confirmedMalicious ?? false,
    threatIntelligence: meta.threatIntelligence ?? null,
  };
};

// ═══════════════════════════════════════════════
// Scan Handlers
// ═══════════════════════════════════════════════

const scanJob = async (req, res) => {
  try {
    const { title, companyName, description, salary, email, phone, website } = req.body;
    if (!title || !companyName || !description) {
      return res.status(400).json({ success: false, message: "Title, company name, and description are required" });
    }

    const inputData = { title, companyName, description, salary, email, phone, website };
    const fullText = `${title} ${companyName} ${description} ${salary || ""} ${email || ""} ${website || ""}`;

    const intelPromise = website
      ? gatherUrlIntelligence(website, { skipRedirects: true }).catch(() => null)
      : Promise.resolve(null);

    const [ruleResult, aiResult, intelResult] = await Promise.all([
      Promise.resolve(analyzeJob(inputData)),
      analyzeWithAI(fullText, "job"),
      intelPromise,
    ]);

    const combinedResult = combineScores(ruleResult, aiResult, intelResult);
    const saved = await saveScanRecord(req.user.id, "job", inputData, combinedResult);

    res.status(201).json({ success: true, scan: saved });
  } catch (error) {
    console.error("Scan Job Error:", error);
    res.status(500).json({ success: false, message: "Unable to complete the analysis. Please try again." });
  }
};

const scanMessage = async (req, res) => {
  try {
    const { message, senderEmail, senderPhone, platform } = req.body;
    if (!message || !String(message).trim()) {
      return res.status(400).json({ success: false, message: "Message content is required" });
    }

    const inputData = { message, senderEmail, senderPhone, platform };
    const fullText = `${message} ${senderEmail || ""} ${platform || ""}`;

    const urlPattern = /https?:\/\/[^\s<>"{}|\\^`\[\]]+/gi;
    const extractedUrls = String(message).match(urlPattern) || [];

    const [ruleResult, aiResult, intelResult] = await Promise.all([
      Promise.resolve(analyzeMessage(inputData)),
      analyzeWithAI(fullText, "message"),
      extractedUrls.length > 0
        ? gatherUrlIntelligence(extractedUrls[0]).catch(() => null)
        : Promise.resolve(null),
    ]);

    const combinedResult = combineScores(ruleResult, aiResult, intelResult);
    const saved = await saveScanRecord(req.user.id, "message", inputData, combinedResult);

    res.status(201).json({ success: true, scan: saved });
  } catch (error) {
    console.error("Scan Message Error:", error);
    res.status(500).json({ success: false, message: "Unable to complete the analysis. Please try again." });
  }
};

const scanPayment = async (req, res) => {
  try {
    const { requestText, amount, reason, method, senderInfo } = req.body;
    if (!requestText && !reason) {
      return res.status(400).json({ success: false, message: "Payment request description or reason is required" });
    }

    const inputData = { requestText, amount, reason, method, senderInfo };
    const fullText = `${requestText || ""} ${amount || ""} ${reason || ""} ${method || ""} ${senderInfo || ""}`;

    const [ruleResult, aiResult] = await Promise.all([
      Promise.resolve(analyzePayment(inputData)),
      analyzeWithAI(fullText, "payment"),
    ]);

    const combinedResult = combineScores(ruleResult, aiResult, null);
    const saved = await saveScanRecord(req.user.id, "payment", inputData, combinedResult);

    res.status(201).json({ success: true, scan: saved });
  } catch (error) {
    console.error("Scan Payment Error:", error);
    res.status(500).json({ success: false, message: "Unable to complete the analysis. Please try again." });
  }
};

const scanRecruiter = async (req, res) => {
  try {
    const { name, email, phone, company, profileUrl } = req.body;
    if (!name && !email) {
      return res.status(400).json({ success: false, message: "Recruiter name or email is required" });
    }

    const inputData = { name, email, phone, company, profileUrl };
    const fullText = `${name || ""} ${email || ""} ${company || ""} ${profileUrl || ""}`;

    const [ruleResult, aiResult] = await Promise.all([
      Promise.resolve(analyzeRecruiter(inputData)),
      analyzeWithAI(fullText, "recruiter"),
    ]);

    const combinedResult = combineScores(ruleResult, aiResult, null);
    const saved = await saveScanRecord(req.user.id, "recruiter", inputData, combinedResult);

    res.status(201).json({ success: true, scan: saved });
  } catch (error) {
    console.error("Scan Recruiter Error:", error);
    res.status(500).json({ success: false, message: "Unable to complete the analysis. Please try again." });
  }
};

const scanUrl = async (req, res) => {
  try {
    const { url } = req.body;
    if (!url || !String(url).trim()) {
      return res.status(400).json({ success: false, message: "URL is required" });
    }

    const sanitizedUrl = String(url).trim().substring(0, 2048);
    const inputData = { url: sanitizedUrl };

    const [ruleResult, aiResult, intelResult] = await Promise.all([
      Promise.resolve(analyzeUrl(inputData)),
      analyzeWithAI(sanitizedUrl, "url"),
      gatherUrlIntelligence(sanitizedUrl).catch((err) => {
        console.error("URL intelligence gathering error:", err.message);
        return { sources: [], score: 0, findings: [], unavailableChecks: [{ source: "Threat Intelligence", reason: err.message }] };
      }),
    ]);

    const combinedResult = combineScores(ruleResult, aiResult, intelResult);
    if (ruleResult.urlAnalysis) {
      combinedResult.urlAnalysis = ruleResult.urlAnalysis;
    }

    const saved = await saveScanRecord(req.user.id, "url", inputData, combinedResult);

    res.status(201).json({ success: true, scan: saved });
  } catch (error) {
    console.error("Scan URL Error:", error);
    res.status(500).json({ success: false, message: "Unable to complete the analysis. Please try again." });
  }
};

// ═══════════════════════════════════════════════
// Real PostgreSQL Analytics Endpoint
// ═══════════════════════════════════════════════

const getAnalytics = async (req, res) => {
  try {
    const { startDate, endDate, scanType } = req.query;
    const params = [req.user.id];
    const conditions = ["s.user_id = $1"];

    if (scanType && scanType !== "all") {
      params.push(scanType);
      conditions.push(`s.scan_type = $${params.length}`);
    }
    if (startDate) {
      params.push(startDate);
      conditions.push(`s.created_at >= $${params.length}::date`);
    }
    if (endDate) {
      params.push(endDate);
      conditions.push(`s.created_at < ($${params.length}::date + INTERVAL '1 day')`);
    }

    const whereClause = conditions.join(" AND ");

    const [scansRes, topFactorsRes, reportsRes] = await Promise.all([
      pool.query(
        `SELECT s.id, s.scan_type, s.input_data, s.risk_score, s.risk_level, s.metadata, s.created_at
         FROM scans s
         WHERE ${whereClause}
         ORDER BY s.created_at DESC`,
        params
      ),
      pool.query(
        `SELECT rf.category, rf.reason, COUNT(*)::int AS occurrences
         FROM risk_factors rf
         INNER JOIN scans s ON s.id = rf.scan_id
         WHERE ${whereClause}
         GROUP BY rf.category, rf.reason
         ORDER BY occurrences DESC
         LIMIT 8`,
        params
      ),
      pool.query(
        `SELECT
           COUNT(*)::int AS total_community_reports,
           COUNT(*) FILTER (WHERE status = 'Confirmed')::int AS confirmed_reports,
           COUNT(*) FILTER (WHERE user_id = $1)::int AS my_reports
         FROM reports`,
        [req.user.id]
      ),
    ]);

    const rows = scansRes.rows;
    const totalScans = rows.length;

    let lowRisk = 0;
    let moderateRisk = 0;
    let highRisk = 0;
    let criticalRisk = 0;
    const uniqueThreatSet = new Set();
    const categoryCounts = { job: 0, message: 0, payment: 0, recruiter: 0, url: 0 };
    const dailyMap = new Map();
    const sourceCounts = new Map();

    for (const row of rows) {
      const score = row.risk_score || 0;
      if (score >= 75) criticalRisk++;
      else if (score >= 50) highRisk++;
      else if (score >= 25) moderateRisk++;
      else lowRisk++;

      if (categoryCounts[row.scan_type] !== undefined) {
        categoryCounts[row.scan_type]++;
      }

      // Unique threats: distinct flagged entities (score >= 50)
      if (score >= 50) {
        const d = row.input_data || {};
        const key = (d.url || d.email || d.companyName || d.title || d.message || String(row.id))
          .toString()
          .trim()
          .toLowerCase()
          .slice(0, 120);
        uniqueThreatSet.add(`${row.scan_type}:${key}`);
      }

      // Daily trend
      const dateStr = new Date(row.created_at).toISOString().slice(0, 10);
      if (!dailyMap.has(dateStr)) {
        dailyMap.set(dateStr, { date: dateStr, total: 0, flagged: 0, safe: 0 });
      }
      const day = dailyMap.get(dateStr);
      day.total++;
      if (score >= 50) day.flagged++;
      else day.safe++;

      // Detection source breakdown
      const srcs = row.metadata?.sources || ["ScamShield Rule Engine"];
      for (const s of srcs) {
        sourceCounts.set(s, (sourceCounts.get(s) || 0) + 1);
      }
    }

    const dailyTrends = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    const detectionSources = Array.from(sourceCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => b.count - a.count);

    res.status(200).json({
      success: true,
      analytics: {
        totalScans,
        uniqueThreats: uniqueThreatSet.size,
        riskDistribution: {
          low: lowRisk,
          moderate: moderateRisk,
          high: highRisk,
          critical: criticalRisk,
        },
        scamCategories: Object.entries(categoryCounts).map(([category, count]) => ({ category, count })),
        dailyTrends,
        topIndicators: topFactorsRes.rows,
        detectionSources,
        communityReports: reportsRes.rows[0] || { total_community_reports: 0, confirmed_reports: 0, my_reports: 0 },
        recentScans: rows.slice(0, 5),
      },
    });
  } catch (error) {
    console.error("Get Analytics Error:", error);
    res.status(500).json({ success: false, message: "Failed to load analytics" });
  }
};

// ═══════════════════════════════════════════════
// History & CRUD
// ═══════════════════════════════════════════════

const getScanHistory = async (req, res) => {
  try {
    const query = await pool.query(
      `SELECT s.*, COALESCE(json_agg(rf.*) FILTER (WHERE rf.id IS NOT NULL), '[]') AS risk_factors
       FROM scans s
       LEFT JOIN risk_factors rf ON rf.scan_id = s.id
       WHERE s.user_id = $1
       GROUP BY s.id
       ORDER BY s.created_at DESC`,
      [req.user.id]
    );

    res.status(200).json({
      success: true,
      count: query.rows.length,
      scans: query.rows.map(hydrateScanRow),
    });
  } catch (error) {
    console.error("Get Scan History Error:", error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const getSingleScan = async (req, res) => {
  try {
    const { id } = req.params;
    if (!/^\d+$/.test(String(id))) {
      return res.status(400).json({ success: false, message: "Invalid scan ID" });
    }

    const query = await pool.query(
      `SELECT s.*, COALESCE(json_agg(rf.*) FILTER (WHERE rf.id IS NOT NULL), '[]') AS risk_factors
       FROM scans s
       LEFT JOIN risk_factors rf ON rf.scan_id = s.id
       WHERE s.id = $1 AND s.user_id = $2
       GROUP BY s.id`,
      [id, req.user.id]
    );

    if (query.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Scan not found" });
    }

    res.status(200).json({ success: true, scan: hydrateScanRow(query.rows[0]) });
  } catch (error) {
    console.error("Get Single Scan Error:", error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const deleteScan = async (req, res) => {
  try {
    const { id } = req.params;
    if (!/^\d+$/.test(String(id))) {
      return res.status(400).json({ success: false, message: "Invalid scan ID" });
    }

    const deleted = await pool.query(
      `DELETE FROM scans WHERE id = $1 AND user_id = $2 RETURNING *`,
      [id, req.user.id]
    );

    if (deleted.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Scan not found" });
    }

    res.status(200).json({ success: true, message: "Scan record deleted successfully" });
  } catch (error) {
    console.error("Delete Scan Error:", error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

module.exports = {
  scanJob,
  scanMessage,
  scanPayment,
  scanRecruiter,
  scanUrl,
  getAnalytics,
  getScanHistory,
  getSingleScan,
  deleteScan,
  combineScores,
};
