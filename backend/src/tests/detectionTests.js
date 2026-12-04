/**
 * ScamShield Automated Test Suite
 * Tests:
 * 1. Deterministic Risk Engine (all 5 scanners + 4-tier classification)
 * 2. Correlation-group deduplication & reproducibility
 * 3. Disposable email & typosquatting detection
 * 4. SSRF private/reserved IP blocking
 * 5. Hybrid score combination & confirmed malicious URL floor
 * 6. Indian MCA CIN parser validation
 *
 * Run: node src/tests/detectionTests.js
 */

const {
  analyzeJob,
  analyzeMessage,
  analyzePayment,
  analyzeRecruiter,
  analyzeUrl,
  getRiskLevel,
} = require("../services/riskEngine");
const { isDisposableEmail } = require("../data/disposableDomains");
const {
  isPrivateOrReservedIp,
  detectTyposquatting,
} = require("../services/urlIntelligenceService");
const { combineScores } = require("../controllers/scanController");
const { parseCin } = require("../services/companyVerificationService");

let passed = 0;
let failed = 0;

const assert = (testName, condition, actual, expected) => {
  if (condition) {
    console.log(`  ✅ ${testName}`);
    passed++;
  } else {
    console.log(`  ❌ ${testName}`);
    console.log(`     Expected: ${expected}`);
    console.log(`     Actual:   ${actual}`);
    failed++;
  }
};

const assertRange = (testName, value, min, max) => {
  assert(testName, value >= min && value <= max, value, `${min}-${max}`);
};

console.log("\n🔍 ScamShield Automated Test Suite");
console.log("═".repeat(60));

// 1. Risk Level Thresholds
console.log("\n📊 Test 1: 4-Tier Risk Classification Thresholds");
assert("0 -> Low Risk", getRiskLevel(0) === "Low Risk", getRiskLevel(0), "Low Risk");
assert("24 -> Low Risk", getRiskLevel(24) === "Low Risk", getRiskLevel(24), "Low Risk");
assert("25 -> Moderate Risk", getRiskLevel(25) === "Moderate Risk", getRiskLevel(25), "Moderate Risk");
assert("49 -> Moderate Risk", getRiskLevel(49) === "Moderate Risk", getRiskLevel(49), "Moderate Risk");
assert("50 -> High Risk", getRiskLevel(50) === "High Risk", getRiskLevel(50), "High Risk");
assert("74 -> High Risk", getRiskLevel(74) === "High Risk", getRiskLevel(74), "High Risk");
assert("75 -> Critical Risk", getRiskLevel(75) === "Critical Risk", getRiskLevel(75), "Critical Risk");
assert("100 -> Critical Risk", getRiskLevel(100) === "Critical Risk", getRiskLevel(100), "Critical Risk");

// 2. Legitimate Job
console.log("\n📋 Test 2: Legitimate Job Posting");
const legitimateJob = analyzeJob({
  title: "Senior Software Engineer",
  companyName: "Google",
  description:
    "Design and maintain distributed backend systems. 5+ years of experience in Go or Python. Competitive salary, equity, and health benefits.",
  salary: "$180,000/year",
  email: "careers@google.com",
  website: "google.com",
});
assertRange("Score should be ≤ 24 (Low Risk)", legitimateJob.score, 0, 24);
assert("Risk level should be Low Risk", legitimateJob.riskLevel === "Low Risk", legitimateJob.riskLevel, "Low Risk");
assert("Evidence coverage is populated", legitimateJob.evidenceCoverage.coveragePercent === 100, legitimateJob.evidenceCoverage.coveragePercent, 100);

// 3. Obvious Job Scam + Deduplication + Reproducibility
console.log("\n📋 Test 3: Obvious Job Scam, Deduplication & Reproducibility");
const scamInput = {
  title: "Data Entry Specialist",
  companyName: "Global Apex Solutions",
  description:
    "Earn $4,200/week working from home! Registration fee of $89 and security deposit required before start. Pay via gift card. Urgent hiring! Send your bank details and OTP.",
  salary: "$4,200/week",
  email: "hr-apex@mailinator.com",
  website: "apex-solutions-fake.xyz",
};
const obviousScam1 = analyzeJob(scamInput);
const obviousScam2 = analyzeJob(scamInput);
assertRange("Score should be ≥ 75 (Critical Risk)", obviousScam1.score, 75, 100);
assert("Reproducible score across runs", obviousScam1.score === obviousScam2.score, obviousScam1.score, obviousScam2.score);
assert(
  "Correlation deduplication prevents double-counting upfront fees",
  obviousScam1.calculationBreakdown.deduplicatedScore < obviousScam1.calculationBreakdown.rawScore,
  obviousScam1.calculationBreakdown.deduplicatedScore,
  `< ${obviousScam1.calculationBreakdown.rawScore}`
);

// 4. Disposable Email Detection
console.log("\n📧 Test 4: Disposable Email Detection");
assert("mailinator.com detected as disposable", isDisposableEmail("test@mailinator.com") === true, true, true);
assert("yopmail.com detected as disposable", isDisposableEmail("hr@yopmail.com") === true, true, true);
assert("microsoft.com is not disposable", isDisposableEmail("hr@microsoft.com") === false, false, false);

// 5. URL Scanner & Typosquatting
console.log("\n🌐 Test 5: URL Scanner & Typosquatting");
const legUrl = analyzeUrl({ url: "https://www.google.com" });
assertRange("Legitimate URL score ≤ 24", legUrl.score, 0, 24);

const phishUrl = analyzeUrl({ url: "http://192.168.1.1/login/verify-account" });
assertRange("Raw IP + HTTP + credential keywords ≥ 50", phishUrl.score, 50, 100);

const typoResult = detectTyposquatting("amaz0n-careers-apply.xyz");
assert("Typosquatting detects amaz0n mimicry", typoResult.suspicious === true, typoResult.suspicious, true);
const officialTypo = detectTyposquatting("careers.google.com");
assert("Official subdomain is not flagged as typosquatting", officialTypo.suspicious === false, officialTypo.suspicious, false);

// 6. Message, Payment & Recruiter Scanners
console.log("\n💬 Test 6: Message, Payment & Recruiter Scanners");
const scamSms = analyzeMessage({
  message: "URGENT: Your bank account has been suspended. Verify OTP and password at http://sbi-verify.xyz/login",
  platform: "SMS",
});
assertRange("Scam SMS score ≥ 50", scamSms.score, 50, 100);

const paymentScam = analyzePayment({
  requestText: "Registration fee of $89 via gift card. 100% refundable after joining. Pay today!",
  amount: "$89",
  method: "Gift Card",
});
assertRange("Payment scam score ≥ 50", paymentScam.score, 50, 100);

const legRecruiter = analyzeRecruiter({
  name: "Sarah Johnson",
  email: "sarah.johnson@microsoft.com",
  company: "Microsoft",
  profileUrl: "https://linkedin.com/in/sarah-johnson",
});
assertRange("Legitimate recruiter ≤ 24", legRecruiter.score, 0, 24);

// 7. SSRF Private IP Protection
console.log("\n🛡️ Test 7: SSRF Private/Reserved IP Protection");
assert("127.0.0.1 blocked", isPrivateOrReservedIp("127.0.0.1") === true, true, true);
assert("10.0.0.5 blocked", isPrivateOrReservedIp("10.0.0.5") === true, true, true);
assert("169.254.169.254 (metadata) blocked", isPrivateOrReservedIp("169.254.169.254") === true, true, true);
assert("192.168.1.1 blocked", isPrivateOrReservedIp("192.168.1.1") === true, true, true);
assert("8.8.8.8 allowed", isPrivateOrReservedIp("8.8.8.8") === false, false, false);

// 8. Hybrid Score Combination & Confirmed Malicious Floor
console.log("\n⚖️ Test 8: Hybrid Score Combination & Confirmed Malicious Floor");
const combinedMalicious = combineScores(
  { score: 0, riskFactors: [], recommendations: [] },
  { available: false, reason: "Not configured" },
  {
    confirmedMalicious: true,
    score: 90,
    sources: ["Google Safe Browsing"],
    checkedSources: [{ name: "Google Safe Browsing", status: "Threat Detected" }],
    unavailableChecks: [],
    findings: [{ source: "Google Safe Browsing", severity: "Critical", weight: 45, finding: "Social engineering match" }],
  }
);
assertRange("Confirmed malicious URL is never diluted below 85", combinedMalicious.score, 85, 100);
assert("Confirmed malicious URL is Critical Risk", combinedMalicious.riskLevel === "Critical Risk", combinedMalicious.riskLevel, "Critical Risk");

// 9. Indian MCA CIN Format Validation
console.log("\n🏢 Test 9: Indian MCA CIN Validation");
const validCin = parseCin("L85110KA1981PLC013115");
assert("Valid CIN parsed", validCin.validFormat === true && validCin.incorporationYear === 1981, validCin.validFormat, true);
const invalidCin = parseCin("INVALID123");
assert("Invalid CIN rejected", invalidCin.validFormat === false, invalidCin.validFormat, false);

console.log("\n" + "═".repeat(60));
console.log(`\n📊 Results: ${passed} passed, ${failed} failed out of ${passed + failed} assertions\n`);
process.exit(failed > 0 ? 1 : 0);
