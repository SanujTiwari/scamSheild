/**
 * ScamShield Community Scam Reporting Controller
 * Supports submission with duplicate detection, user privacy protection,
 * community feed with search/filter, and authorized status updates.
 */

const pool = require("../config/db");

const VALID_SCAM_TYPES = new Set(["job", "message", "payment", "recruiter", "url"]);
const VALID_STATUSES = ["Pending", "Under Review", "Confirmed", "Resolved", "Rejected"];

const computeTargetIdentifier = ({ scamType, companyName, recruiterInfo, evidence }) => {
  const raw = (recruiterInfo || companyName || evidence || "").trim().toLowerCase();
  if (!raw) return null;
  return `${scamType}:${raw.replace(/^https?:\/\/(www\.)?/, "").slice(0, 200)}`;
};

const createReport = async (req, res) => {
  try {
    const { scanId, scamType, companyName, recruiterInfo, description, evidence } = req.body;

    if (!scamType || !VALID_SCAM_TYPES.has(scamType)) {
      return res.status(400).json({
        success: false,
        message: "Valid scam type is required (job, message, payment, recruiter, url)",
      });
    }

    if (!description || String(description).trim().length < 15) {
      return res.status(400).json({
        success: false,
        message: "Please provide a detailed description (at least 15 characters).",
      });
    }

    const cleanDesc = String(description).trim().slice(0, 5000);
    const cleanEvidence = evidence ? String(evidence).trim().slice(0, 3000) : null;
    const cleanCompany = companyName ? String(companyName).trim().slice(0, 255) : null;
    const cleanRecruiter = recruiterInfo ? String(recruiterInfo).trim().slice(0, 255) : null;
    const targetIdentifier = computeTargetIdentifier({
      scamType,
      companyName: cleanCompany,
      recruiterInfo: cleanRecruiter,
      evidence: cleanEvidence,
    });

    // Duplicate detection: prevent same user from submitting the exact same target within 24 hours
    if (targetIdentifier) {
      const dupCheck = await pool.query(
        `SELECT id FROM reports
         WHERE user_id = $1 AND target_identifier = $2 AND created_at > NOW() - INTERVAL '24 hours'
         LIMIT 1`,
        [req.user.id, targetIdentifier]
      );
      if (dupCheck.rows.length > 0) {
        return res.status(409).json({
          success: false,
          message: "You have already submitted a report for this target within the last 24 hours.",
        });
      }
    }

    const newReport = await pool.query(
      `INSERT INTO reports (user_id, scan_id, scam_type, company_name, recruiter_info, description, evidence, target_identifier, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'Pending')
       RETURNING id, scan_id, scam_type, company_name, recruiter_info, description, evidence, status, created_at`,
      [
        req.user.id,
        scanId && /^\d+$/.test(String(scanId)) ? Number(scanId) : null,
        scamType,
        cleanCompany,
        cleanRecruiter,
        cleanDesc,
        cleanEvidence,
        targetIdentifier,
      ]
    );

    let relatedReportsCount = 0;
    if (targetIdentifier) {
      const countRes = await pool.query(
        `SELECT COUNT(*)::int AS cnt FROM reports WHERE target_identifier = $1`,
        [targetIdentifier]
      );
      relatedReportsCount = countRes.rows[0]?.cnt || 1;
    }

    res.status(201).json({
      success: true,
      report: newReport.rows[0],
      relatedReportsCount,
      message: "Scam report submitted for review.",
    });
  } catch (error) {
    console.error("Create Report Error:", error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const getUserReports = async (req, res) => {
  try {
    const reports = await pool.query(
      `SELECT id, scan_id, scam_type, company_name, recruiter_info, description, evidence, status, created_at, updated_at
       FROM reports
       WHERE user_id = $1
       ORDER BY created_at DESC`,
      [req.user.id]
    );

    res.status(200).json({
      success: true,
      count: reports.rows.length,
      reports: reports.rows,
    });
  } catch (error) {
    console.error("Get User Reports Error:", error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const getCommunityReports = async (req, res) => {
  try {
    const { q, scamType, status } = req.query;
    const params = [];
    const conditions = ["r.status <> 'Rejected'"];

    if (scamType && scamType !== "all" && VALID_SCAM_TYPES.has(scamType)) {
      params.push(scamType);
      conditions.push(`r.scam_type = $${params.length}`);
    }

    if (status && status !== "all" && VALID_STATUSES.includes(status)) {
      params.push(status);
      conditions.push(`r.status = $${params.length}`);
    }

    if (q && String(q).trim()) {
      params.push(`%${String(q).trim().toLowerCase()}%`);
      const idx = params.length;
      conditions.push(
        `(LOWER(COALESCE(r.company_name, '')) LIKE $${idx} OR LOWER(COALESCE(r.recruiter_info, '')) LIKE $${idx} OR LOWER(r.description) LIKE $${idx})`
      );
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";

    // Privacy-safe projection: never exposes user_id, user email, or user name
    const query = await pool.query(
      `SELECT
         r.id,
         r.scam_type,
         r.company_name,
         r.recruiter_info,
         r.description,
         r.evidence,
         r.status,
         r.created_at,
         r.updated_at,
         CASE
           WHEN r.status = 'Confirmed' THEN 'Confirmed Fraud'
           WHEN r.status = 'Resolved' THEN 'Resolved'
           ELSE 'Unverified Community Report'
         END AS verification_label
       FROM reports r
       ${whereClause}
       ORDER BY r.created_at DESC
       LIMIT 100`,
      params
    );

    res.status(200).json({
      success: true,
      count: query.rows.length,
      reports: query.rows,
    });
  } catch (error) {
    console.error("Get Community Reports Error:", error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

const updateOwnOrAdminReportStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;

    if (!/^\d+$/.test(String(id))) {
      return res.status(400).json({ success: false, message: "Invalid report ID" });
    }
    if (!status || !VALID_STATUSES.includes(status)) {
      return res.status(400).json({
        success: false,
        message: `Invalid status. Must be one of: ${VALID_STATUSES.join(", ")}`,
      });
    }

    const userRes = await pool.query("SELECT role FROM users WHERE id = $1", [req.user.id]);
    const isAdmin = userRes.rows[0]?.role === "admin";

    const existing = await pool.query("SELECT id, user_id FROM reports WHERE id = $1", [id]);
    if (existing.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Report not found" });
    }

    const isOwner = existing.rows[0].user_id === req.user.id;
    if (!isAdmin && !(isOwner && status === "Resolved")) {
      return res.status(403).json({
        success: false,
        message: "Forbidden: Only admins can moderate reports, or owners can mark their own report Resolved.",
      });
    }

    const updated = await pool.query(
      `UPDATE reports SET status = $1, updated_at = NOW() WHERE id = $2
       RETURNING id, scam_type, company_name, recruiter_info, description, evidence, status, created_at, updated_at`,
      [status, id]
    );

    res.status(200).json({
      success: true,
      report: updated.rows[0],
      message: `Report status updated to ${status}`,
    });
  } catch (error) {
    console.error("Update Report Status Error:", error);
    res.status(500).json({ success: false, message: "Server Error" });
  }
};

module.exports = {
  createReport,
  getUserReports,
  getCommunityReports,
  updateOwnOrAdminReportStatus,
};
