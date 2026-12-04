const express = require("express");
const router = express.Router();
const protect = require("../middleware/authMiddleware");
const {
  createReport,
  getUserReports,
  getCommunityReports,
  updateOwnOrAdminReportStatus,
} = require("../controllers/reportController");

router.post("/", protect, createReport);
router.get("/my-reports", protect, getUserReports);
router.get("/community", protect, getCommunityReports);
router.patch("/:id/status", protect, updateOwnOrAdminReportStatus);

module.exports = router;
