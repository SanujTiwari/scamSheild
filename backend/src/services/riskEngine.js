/**
 * ScamShield Risk Engine V4
 * Transparent, Explainable, Weighted Multi-Signal Scoring Engine (0–100)
 *
 * Risk Categories:
 *   0–24  : Low Risk
 *   25–49 : Moderate Risk
 *   50–74 : High Risk
 *   75–100: Critical Risk
 *
 * Key Guarantees:
 * - Configurable indicator weights
 * - Duplicate indicator prevention (by unique indicator ID)
 * - Correlation-group deduplication (prevents double-counting correlated signals)
 * - Missing information is not treated as malicious by default
 * - Separate confidence and evidenceCoverage metrics
 * - Reproducible calculationBreakdown for every scan
 */

const {
  extractEmailDomain,
  isDisposableEmail,
  isFreeEmailDomain,
} = require("../data/disposableDomains");

// ═══════════════════════════════════════════════
// Configurable Scoring Model & Thresholds
// ═══════════════════════════════════════════════

const RISK_THRESHOLDS = {
  LOW: 24,
  MODERATE: 49,
  HIGH: 74,
  // 75–100 = Critical Risk
};

const INDICATOR_WEIGHTS = {
  // Payment Risk
  PAY_REGISTRATION_FEE: 25,
  PAY_SECURITY_DEPOSIT: 24,
  PAY_TRAINING_FEE: 22,
  PAY_INVESTMENT_KIT: 24,
  PAY_DIRECT_AMOUNT: 22,
  PAY_ADMIN_FEE: 20,
  PAY_EQUIPMENT_DEPOSIT: 20,
  PAY_ID_CARD_FEE: 20,
  PAY_PERSONAL_PLATFORM: 14,
  PAY_PERSONAL_BANK: 22,
  PAY_CRYPTO: 22,
  PAY_GIFT_CARD: 26,
  PAY_UNPAID_BALANCE: 18,
  PAY_REFUND_BAIT: 16,
  PAY_URGENT_DEADLINE: 14,

  // Data Theft Risk
  DATA_OTP_REQUEST: 26,
  DATA_CARD_DETAILS: 26,
  DATA_CREDENTIALS: 24,
  DATA_BANK_DETAILS: 20,
  DATA_GOV_ID: 18,

  // Communication & Identity Risk
  COMM_DISPOSABLE_EMAIL: 26,
  COMM_FREE_EMAIL_RECRUITER: 18,
  COMM_FREE_EMAIL_TEXT: 12,
  COMM_DOMAIN_MISMATCH: 18,
  COMM_INSTANT_MESSAGING: 14,
  COMM_IM_EXCLUSIVE: 18,
  ID_BRAND_IMPERSONATION: 20,
  ID_MALFORMED_PROFILE: 10,
  ID_NON_PRO_PROFILE: 8,
  ID_SHORT_PHONE: 8,

  // Content & Behavior Risk
  CONTENT_UNREALISTIC_SALARY: 20,
  CONTENT_EXAGGERATED_EARNINGS: 18,
  CONTENT_GUARANTEED_INCOME: 16,
  CONTENT_NO_EXP_SENIOR: 15,
  CONTENT_UNLIMITED_INCOME: 18,
  CONTENT_WFH_EARN: 12,
  CONTENT_EASY_HIGH_PAY: 14,
  CONTENT_DAILY_PAYOUT: 10,
  CONTENT_MLM: 18,
  CONTENT_REFERRAL_CHAIN: 12,
  BEHAVIOR_URGENCY: 14,
  BEHAVIOR_SCARCITY: 8,
  BEHAVIOR_UNSOLICITED_WIN: 20,
  BEHAVIOR_ACCOUNT_THREAT: 22,
  BEHAVIOR_LEGAL_THREAT: 20,
  BEHAVIOR_CONSEQUENCE_THREAT: 12,
  COMPANY_HIGH_RISK_TLD: 15,

  // URL Risk
  URL_INSECURE_HTTP: 16,
  URL_SHORTENER: 16,
  URL_MALFORMED: 25,
  URL_RAW_IP: 25,
  URL_SUSPICIOUS_TLD: 15,
  URL_EXCESSIVE_SUBDOMAINS: 14,
  URL_LONG_LENGTH: 10,
  URL_AT_SYMBOL: 20,
  URL_DOUBLE_ENCODING: 18,
  URL_EXCESSIVE_HYPHENS: 12,
  URL_SENSITIVE_KEYWORDS: 16,
  URL_BRAND_IMPERSONATION: 24,
  URL_PUNYCODE: 18,
  URL_HOMOGLYPH_DIGITS: 12,
  URL_HIGH_ENTROPY: 14,
};

const getRiskLevel = (score) => {
  if (score <= RISK_THRESHOLDS.LOW) return "Low Risk";
  if (score <= RISK_THRESHOLDS.MODERATE) return "Moderate Risk";
  if (score <= RISK_THRESHOLDS.HIGH) return "High Risk";
  return "Critical Risk";
};

const getSeverity = (factorScore) => {
  if (factorScore >= 24) return "Critical";
  if (factorScore >= 15) return "High";
  if (factorScore >= 8) return "Medium";
  return "Low";
};

/**
 * Diminishing-returns normalization above 65 to keep 0-100 scale well-calibrated
 * while allowing severe multi-signal scams to reach 75-100.
 */
const normalizeScore = (deduplicatedScore) => {
  if (deduplicatedScore <= 0) return 0;
  if (deduplicatedScore <= 65) return Math.min(Math.round(deduplicatedScore), 100);
  const excess = deduplicatedScore - 65;
  const compressed = 65 + 35 * (1 - Math.exp(-excess / 55));
  return Math.min(Math.round(compressed), 100);
};

// ═══════════════════════════════════════════════
// Signal Collector (Deduplication & Correlation Control)
// ═══════════════════════════════════════════════

class SignalCollector {
  constructor(totalEvaluableChecks) {
    this.totalEvaluableChecks = totalEvaluableChecks;
    this.providedChecks = 0;
    this.seenIds = new Set();
    this.correlationGroups = new Map(); // group -> maxWeightApplied
    this.factors = [];
    this.rawScore = 0;
    this.deduplicatedScore = 0;
  }

  markCheckAvailable(count = 1) {
    this.providedChecks += count;
  }

  add({ id, category, reason, weight, correlationGroup = null, evidence = null, explanation = null }) {
    if (this.seenIds.has(id)) return;
    this.seenIds.add(id);

    this.rawScore += weight;

    let appliedWeight = weight;
    let deduplicatedNote = null;

    if (correlationGroup) {
      const prevMax = this.correlationGroups.get(correlationGroup) || 0;
      if (weight <= prevMax) {
        // Already counted a stronger or equal signal in this correlation group
        appliedWeight = 0;
        deduplicatedNote = `Correlated with existing ${correlationGroup} signal (not double-counted)`;
      } else {
        // New stronger signal in this group: only add the delta
        appliedWeight = weight - prevMax;
        this.correlationGroups.set(correlationGroup, weight);
        if (prevMax > 0) {
          deduplicatedNote = `Upgraded ${correlationGroup} group weight (+${appliedWeight} net)`;
        }
      }
    }

    this.deduplicatedScore += appliedWeight;

    this.factors.push({
      id,
      category,
      reason,
      score: appliedWeight,
      baseWeight: weight,
      correlationGroup,
      evidence,
      explanation: explanation || reason,
      deduplicatedNote,
      severity: getSeverity(weight),
    });
  }

  finalize(extraFields = {}) {
    const score = normalizeScore(this.deduplicatedScore);
    const riskLevel = getRiskLevel(score);

    const coverageRatio = this.totalEvaluableChecks > 0
      ? Math.min(1, this.providedChecks / this.totalEvaluableChecks)
      : 0;
    const coveragePercent = Math.round(coverageRatio * 100);

    // Confidence reflects how much input evidence was available + signal clarity
    const uniqueCats = new Set(this.factors.map((f) => f.category)).size;
    const signalClarity = this.factors.length > 0 ? Math.min(1, 0.5 + uniqueCats * 0.12) : 0.7;
    const confidence = Math.round((coverageRatio * 0.65 + signalClarity * 0.35) * 100) / 100;

    return {
      score,
      riskLevel,
      confidence,
      evidenceCoverage: {
        checkedSignals: this.providedChecks,
        totalSignals: this.totalEvaluableChecks,
        coveragePercent,
      },
      calculationBreakdown: {
        rawScore: this.rawScore,
        deduplicatedScore: this.deduplicatedScore,
        normalizedScore: score,
        factorsCount: this.factors.length,
        contributions: this.factors.map((f) => ({
          id: f.id,
          category: f.category,
          reason: f.reason,
          baseWeight: f.baseWeight,
          appliedWeight: f.score,
          correlationGroup: f.correlationGroup,
          evidence: f.evidence,
        })),
      },
      riskFactors: this.factors,
      reasons: this.factors.map((f) => f.reason),
      recommendations: generateRecommendations(this.factors),
      ...extraFields,
    };
  }
}

// ═══════════════════════════════════════════════
// Recommendation Generator
// ═══════════════════════════════════════════════

const generateRecommendations = (riskFactors) => {
  const recommendations = new Set();
  const categories = new Set(riskFactors.map((f) => f.category));

  if (categories.has("Payment Risk")) {
    recommendations.add("Do not make any upfront payments, registration fees, or security deposits.");
    recommendations.add("Legitimate employers never ask candidates to pay for employment or onboarding.");
  }
  if (categories.has("Communication Risk")) {
    recommendations.add("Avoid conducting interviews or onboarding exclusively via WhatsApp or Telegram.");
    recommendations.add("Verify communication comes from the company's official corporate email domain.");
  }
  if (categories.has("Company Risk") || categories.has("Identity Risk")) {
    recommendations.add("Verify the organization through official public business registries and corporate websites.");
  }
  if (categories.has("URL Risk")) {
    recommendations.add("Do not click unverified links or enter credentials on suspicious or non-HTTPS domains.");
    recommendations.add("Inspect the domain carefully for typosquatting or brand impersonation.");
  }
  if (categories.has("Behavior Risk") || categories.has("Social Engineering")) {
    recommendations.add("Be cautious of artificial urgency, threats, or offers that seem too good to be true.");
  }
  if (categories.has("Content Risk")) {
    recommendations.add("Benchmark salary and role expectations against verified industry standards.");
  }
  if (categories.has("Data Theft Risk")) {
    recommendations.add("Never share OTPs, PINs, passwords, card CVVs, or banking credentials.");
  }
  if (categories.has("Threat Intelligence")) {
    recommendations.add("This URL was flagged by external threat intelligence. Do not visit it.");
  }
  if (recommendations.size === 0) {
    recommendations.add("No major red flags detected. Still verify the organization independently before sharing personal documents.");
  }
  return Array.from(recommendations);
};

// Helper to extract matching snippet for evidence
const matchSnippet = (text, regex) => {
  const m = text.match(regex);
  return m ? m[0].trim().slice(0, 80) : null;
};

// ═══════════════════════════════════════════════
// 1. JOB SCAM SCANNER
// ═══════════════════════════════════════════════

const analyzeJob = (jobData = {}) => {
  const title = (jobData.title || "").trim();
  const companyName = (jobData.companyName || "").trim();
  const description = (jobData.description || "").trim();
  const salary = (jobData.salary || "").trim();
  const email = (jobData.email || "").trim();
  const phone = (jobData.phone || "").trim();
  const website = (jobData.website || "").trim();

  const text = `${title} ${companyName} ${description} ${salary} ${email} ${phone} ${website}`.toLowerCase();
  const collector = new SignalCollector(6);

  if (title) collector.markCheckAvailable();
  if (companyName) collector.markCheckAvailable();
  if (description) collector.markCheckAvailable();
  if (salary) collector.markCheckAvailable();
  if (email) collector.markCheckAvailable();
  if (website) collector.markCheckAvailable();

  // Payment Risk (correlation group: job_upfront_fee)
  const regFee = /(?:registration|application|enrollment|joining)\s*fee/i;
  if (regFee.test(text)) {
    collector.add({
      id: "PAY_REGISTRATION_FEE",
      category: "Payment Risk",
      reason: "Registration or application fee requested before employment",
      weight: INDICATOR_WEIGHTS.PAY_REGISTRATION_FEE,
      correlationGroup: "job_upfront_fee",
      evidence: matchSnippet(text, regFee),
    });
  }

  const secDep = /(?:security|refundable)\s*deposit|caution\s*money/i;
  if (secDep.test(text)) {
    collector.add({
      id: "PAY_SECURITY_DEPOSIT",
      category: "Payment Risk",
      reason: "Security deposit or caution money required upfront",
      weight: INDICATOR_WEIGHTS.PAY_SECURITY_DEPOSIT,
      correlationGroup: "job_upfront_fee",
      evidence: matchSnippet(text, secDep),
    });
  }

  const trainFee = /(?:training|course|certification)\s*(?:fee|charge|cost|payment)/i;
  if (trainFee.test(text)) {
    collector.add({
      id: "PAY_TRAINING_FEE",
      category: "Payment Risk",
      reason: "Mandatory training fee charged to applicant",
      weight: INDICATOR_WEIGHTS.PAY_TRAINING_FEE,
      correlationGroup: "job_upfront_fee",
      evidence: matchSnippet(text, trainFee),
    });
  }

  const equipFee = /(?:laptop|equipment|device)\s*(?:deposit|fee|charge|payment)/i;
  if (equipFee.test(text)) {
    collector.add({
      id: "PAY_EQUIPMENT_DEPOSIT",
      category: "Payment Risk",
      reason: "Equipment deposit or device fee requested before starting",
      weight: INDICATOR_WEIGHTS.PAY_EQUIPMENT_DEPOSIT,
      correlationGroup: "job_upfront_fee",
      evidence: matchSnippet(text, equipFee),
    });
  }

  const directPay = /pay\s*(?:rs\.?|₹|\$|usd)\s*\d+|send\s*(?:money|payment|amount)|transfer\s*(?:rs\.?|₹|\$)\s*\d+/i;
  if (directPay.test(text)) {
    collector.add({
      id: "PAY_DIRECT_AMOUNT",
      category: "Payment Risk",
      reason: "Direct payment amount specified as condition of employment",
      weight: INDICATOR_WEIGHTS.PAY_DIRECT_AMOUNT,
      correlationGroup: "job_upfront_fee",
      evidence: matchSnippet(text, directPay),
    });
  }

  const adminFee = /(?:processing|admin|documentation|background\s*check)\s*(?:fee|charge)/i;
  if (adminFee.test(text)) {
    collector.add({
      id: "PAY_ADMIN_FEE",
      category: "Payment Risk",
      reason: "Processing or administrative fee demanded from candidate",
      weight: INDICATOR_WEIGHTS.PAY_ADMIN_FEE,
      correlationGroup: "job_upfront_fee",
      evidence: matchSnippet(text, adminFee),
    });
  }

  // Payment Method Risk
  const personalPay = /\b(?:upi|gpay|paytm|phonepe|google\s*pay|zelle|venmo|cashapp|cash\s*app)\b/i;
  if (personalPay.test(text)) {
    collector.add({
      id: "PAY_PERSONAL_PLATFORM",
      category: "Payment Risk",
      reason: "Personal payment platform mentioned in job posting",
      weight: INDICATOR_WEIGHTS.PAY_PERSONAL_PLATFORM,
      correlationGroup: "payment_method",
      evidence: matchSnippet(text, personalPay),
    });
  }

  const cryptoPay = /\b(?:crypto|bitcoin|btc|usdt|ethereum|eth|wallet\s*address)\b/i;
  if (cryptoPay.test(text)) {
    collector.add({
      id: "PAY_CRYPTO",
      category: "Payment Risk",
      reason: "Cryptocurrency payment method mentioned",
      weight: INDICATOR_WEIGHTS.PAY_CRYPTO,
      correlationGroup: "payment_method",
      evidence: matchSnippet(text, cryptoPay),
    });
  }

  const giftCard = /gift\s*card/i;
  if (giftCard.test(text)) {
    collector.add({
      id: "PAY_GIFT_CARD",
      category: "Payment Risk",
      reason: "Gift card payment requested — strong indicator of advance-fee fraud",
      weight: INDICATOR_WEIGHTS.PAY_GIFT_CARD,
      correlationGroup: "payment_method",
      evidence: matchSnippet(text, giftCard),
    });
  }

  // Communication & Email Domain Risk
  if (email) {
    const emailDomain = extractEmailDomain(email);
    if (isDisposableEmail(emailDomain)) {
      collector.add({
        id: "COMM_DISPOSABLE_EMAIL",
        category: "Communication Risk",
        reason: `Recruiter uses a disposable temporary email domain (${emailDomain})`,
        weight: INDICATOR_WEIGHTS.COMM_DISPOSABLE_EMAIL,
        correlationGroup: "email_domain",
        evidence: email,
      });
    } else if (isFreeEmailDomain(emailDomain)) {
      collector.add({
        id: "COMM_FREE_EMAIL_RECRUITER",
        category: "Communication Risk",
        reason: `Recruiter using free public email domain (${emailDomain}) for official hiring`,
        weight: INDICATOR_WEIGHTS.COMM_FREE_EMAIL_RECRUITER,
        correlationGroup: "email_domain",
        evidence: email,
      });
    } else if (website) {
      const siteDomain = website.toLowerCase().replace(/^(https?:\/\/)?(www\.)?/, "").split("/")[0];
      if (siteDomain && emailDomain && emailDomain !== siteDomain && !emailDomain.endsWith(`.${siteDomain}`)) {
        collector.add({
          id: "COMM_DOMAIN_MISMATCH",
          category: "Identity Risk",
          reason: `Recruiter email domain (${emailDomain}) does not match company website (${siteDomain})`,
          weight: INDICATOR_WEIGHTS.COMM_DOMAIN_MISMATCH,
          correlationGroup: "email_domain",
          evidence: `${emailDomain} vs ${siteDomain}`,
        });
      }
    }
  } else {
    const freeEmailInDesc = /(?:@)(?:gmail|yahoo|hotmail|outlook|aol|protonmail|rediffmail)\.(?:com|co\.in|net)/i;
    if (freeEmailInDesc.test(description)) {
      collector.add({
        id: "COMM_FREE_EMAIL_TEXT",
        category: "Communication Risk",
        reason: "Free public email domain referenced in job description",
        weight: INDICATOR_WEIGHTS.COMM_FREE_EMAIL_TEXT,
        correlationGroup: "email_domain",
        evidence: matchSnippet(description, freeEmailInDesc),
      });
    }
  }

  const imExclusive = /(?:whatsapp|telegram|signal)\s*(?:only|exclusively|directly)/i;
  const imGeneral = /(?:contact|reach|message|dm|call)\s+(?:\w+\s+){0,5}(?:on|via|through|at)\s+(?:whatsapp|telegram|signal|wechat)|\b(?:on|via|through)\s+(?:whatsapp|telegram|signal|wechat)\b/i;
  if (imExclusive.test(text)) {
    collector.add({
      id: "COMM_IM_EXCLUSIVE",
      category: "Communication Risk",
      reason: "Communication restricted exclusively to instant messaging",
      weight: INDICATOR_WEIGHTS.COMM_IM_EXCLUSIVE,
      correlationGroup: "informal_channel",
      evidence: matchSnippet(text, imExclusive),
    });
  } else if (imGeneral.test(text)) {
    collector.add({
      id: "COMM_INSTANT_MESSAGING",
      category: "Communication Risk",
      reason: "Communication directed via informal messaging platform",
      weight: INDICATOR_WEIGHTS.COMM_INSTANT_MESSAGING,
      correlationGroup: "informal_channel",
      evidence: matchSnippet(text, imGeneral),
    });
  }

  // Content Risk (Salary & Earnings)
  const salaryMatch = salary.toLowerCase().match(/[\$₹]\s*([\d,]+)/);
  if (salaryMatch) {
    const amount = parseInt(salaryMatch[1].replace(/,/g, ""), 10);
    const isEntryLevel = /data\s*entry|typing|form\s*fill|copy\s*paste|survey|click/i.test(text);
    if (isEntryLevel && amount > 2000) {
      collector.add({
        id: "CONTENT_UNREALISTIC_SALARY",
        category: "Content Risk",
        reason: `Unrealistic compensation ($${amount}) for entry-level task description`,
        weight: INDICATOR_WEIGHTS.CONTENT_UNREALISTIC_SALARY,
        correlationGroup: "earnings_claim",
        evidence: salary,
      });
    }
  }

  const exagEarnings = /(?:earn|make|get|salary)\s*(?:rs\.?|₹)\s*(?:\d{1,2},?\d{2},?\d{3}|\d+\s*(?:lakh|lac))|(?:earn|make)\s*\$\s*\d{4,}\s*\/?\s*(?:week|day)/i;
  if (exagEarnings.test(text)) {
    collector.add({
      id: "CONTENT_EXAGGERATED_EARNINGS",
      category: "Content Risk",
      reason: "Unrealistic or exaggerated earnings claim",
      weight: INDICATOR_WEIGHTS.CONTENT_EXAGGERATED_EARNINGS,
      correlationGroup: "earnings_claim",
      evidence: matchSnippet(text, exagEarnings),
    });
  }

  if (/guaranteed\s*(?:income|salary|earnings|return|payment)/i.test(text)) {
    collector.add({
      id: "CONTENT_GUARANTEED_INCOME",
      category: "Content Risk",
      reason: "Guaranteed income/earnings promise",
      weight: INDICATOR_WEIGHTS.CONTENT_GUARANTEED_INCOME,
      correlationGroup: "earnings_claim",
    });
  }

  if (/no\s*(?:experience|skill|qualification|degree|education)\s*(?:required|needed|necessary)/i.test(text) &&
      /(?:manager|director|executive|lead|head|vp|vice\s*president|chief|senior|principal)/i.test(title)) {
    collector.add({
      id: "CONTENT_NO_EXP_SENIOR",
      category: "Content Risk",
      reason: "No experience required for senior-level title",
      weight: INDICATOR_WEIGHTS.CONTENT_NO_EXP_SENIOR,
    });
  }

  if (/(?:unlimited|passive)\s*(?:income|earnings|money)/i.test(text)) {
    collector.add({
      id: "CONTENT_UNLIMITED_INCOME",
      category: "Content Risk",
      reason: "Unlimited or passive income claim",
      weight: INDICATOR_WEIGHTS.CONTENT_UNLIMITED_INCOME,
      correlationGroup: "earnings_claim",
    });
  }

  if (/(?:mlm|multi\s*level\s*marketing|network\s*marketing|downline|upline|pyramid)/i.test(text)) {
    collector.add({
      id: "CONTENT_MLM",
      category: "Content Risk",
      reason: "Multi-level marketing or pyramid scheme indicators detected",
      weight: INDICATOR_WEIGHTS.CONTENT_MLM,
    });
  }

  // Behavior Risk
  const urgencyRegex = /(?:urgent(?:ly)?|immediate(?:ly)?|asap|right\s*now|today\s*only|last\s*chance|hurry|act\s*(?:now|fast|quickly)|don'?t\s*(?:miss|delay|wait))/i;
  if (urgencyRegex.test(text)) {
    collector.add({
      id: "BEHAVIOR_URGENCY",
      category: "Behavior Risk",
      reason: "High-pressure urgency tactics detected",
      weight: INDICATOR_WEIGHTS.BEHAVIOR_URGENCY,
      correlationGroup: "pressure_tactics",
      evidence: matchSnippet(text, urgencyRegex),
    });
  }

  if (/limited\s*(?:seats?|spots?|positions?|openings?|vacancies)/i.test(text)) {
    collector.add({
      id: "BEHAVIOR_SCARCITY",
      category: "Behavior Risk",
      reason: "Artificial scarcity claim creates false urgency",
      weight: INDICATOR_WEIGHTS.BEHAVIOR_SCARCITY,
      correlationGroup: "pressure_tactics",
    });
  }

  // Data Theft Risk
  if (/(?:otp|one\s*time\s*(?:password|pin|code)|verification\s*code|2fa\s*code)/i.test(text)) {
    collector.add({
      id: "DATA_OTP_REQUEST",
      category: "Data Theft Risk",
      reason: "OTP or verification code requested — classic phishing indicator",
      weight: INDICATOR_WEIGHTS.DATA_OTP_REQUEST,
    });
  }
  if (/(?:(?:credit|debit)\s*card|cvv|card\s*number|expiry\s*date)/i.test(text)) {
    collector.add({
      id: "DATA_CARD_DETAILS",
      category: "Data Theft Risk",
      reason: "Credit/debit card information requested during hiring",
      weight: INDICATOR_WEIGHTS.DATA_CARD_DETAILS,
    });
  }
  if (/(?:bank\s*(?:details?|account|info)|account\s*number|routing\s*number|ifsc|swift)/i.test(text)) {
    collector.add({
      id: "DATA_BANK_DETAILS",
      category: "Data Theft Risk",
      reason: "Banking details requested prematurely at application stage",
      weight: INDICATOR_WEIGHTS.DATA_BANK_DETAILS,
    });
  }
  if (/(?:ssn|social\s*security|aadhaar|aadhar|pan\s*card|passport\s*(?:number|copy|scan))/i.test(text)) {
    collector.add({
      id: "DATA_GOV_ID",
      category: "Data Theft Risk",
      reason: "Government identity document requested prematurely",
      weight: INDICATOR_WEIGHTS.DATA_GOV_ID,
    });
  }
  if (/(?:password|pin|login\s*credentials)/i.test(text)) {
    collector.add({
      id: "DATA_CREDENTIALS",
      category: "Data Theft Risk",
      reason: "Password or login credentials requested",
      weight: INDICATOR_WEIGHTS.DATA_CREDENTIALS,
    });
  }

  // Company TLD risk
  if (website && /\.(?:xyz|top|site|work|click|loan|buzz|gq|ml|tk|cf|ga|icu)$/i.test(website)) {
    collector.add({
      id: "COMPANY_HIGH_RISK_TLD",
      category: "Company Risk",
      reason: "Company website uses a high-risk top-level domain",
      weight: INDICATOR_WEIGHTS.COMPANY_HIGH_RISK_TLD,
      evidence: website,
    });
  }

  return collector.finalize();
};

// ═══════════════════════════════════════════════
// 2. MESSAGE SCAM SCANNER
// ═══════════════════════════════════════════════

const analyzeMessage = (messageData = {}) => {
  const message = (messageData.message || "").trim();
  const senderEmail = (messageData.senderEmail || "").trim();
  const platform = (messageData.platform || "").trim();
  const text = `${message} ${senderEmail} ${platform}`.toLowerCase();

  const collector = new SignalCollector(5);
  if (message) collector.markCheckAvailable();
  if (senderEmail) collector.markCheckAvailable();
  if (platform) collector.markCheckAvailable();

  if (/(?:congratulations?|congrats)\s*[!.]?\s*(?:you(?:'ve| have)?|your|dear)\s*(?:been\s*)?(?:selected|chosen|hired|won|awarded|approved)/i.test(text) ||
      /you(?:'ve| have)?\s*(?:won|received|been\s*awarded|been\s*gifted)\s*(?:a\s*)?(?:prize|reward|gift|bonus|cashback|lottery)/i.test(text)) {
    collector.add({
      id: "BEHAVIOR_UNSOLICITED_WIN",
      category: "Social Engineering",
      reason: "Unsolicited selection, prize, or reward notification",
      weight: INDICATOR_WEIGHTS.BEHAVIOR_UNSOLICITED_WIN,
    });
  }

  const payAmount = /(?:pay|send|transfer|deposit)\s*(?:rs\.?|₹|\$|usd|inr|gbp|€)?\s*\d+/i;
  const feeAmount = /(?:fee|charge|payment|amount|deposit)\s*(?:of\s*)?(?:rs\.?|₹|\$)?\s*\d+/i;
  if (payAmount.test(text)) {
    collector.add({
      id: "PAY_DIRECT_AMOUNT",
      category: "Payment Risk",
      reason: "Specific payment amount requested in message",
      weight: INDICATOR_WEIGHTS.PAY_DIRECT_AMOUNT,
      correlationGroup: "msg_payment",
      evidence: matchSnippet(text, payAmount),
    });
  } else if (feeAmount.test(text)) {
    collector.add({
      id: "PAY_ADMIN_FEE",
      category: "Payment Risk",
      reason: "Fee or charge specified in message",
      weight: INDICATOR_WEIGHTS.PAY_ADMIN_FEE,
      correlationGroup: "msg_payment",
      evidence: matchSnippet(text, feeAmount),
    });
  }

  if (/(?:unpaid|pending|outstanding|overdue)\s*(?:fee|balance|payment|charge|bill|amount)/i.test(text)) {
    collector.add({
      id: "PAY_UNPAID_BALANCE",
      category: "Payment Risk",
      reason: "Claim of unpaid fee or overdue balance",
      weight: INDICATOR_WEIGHTS.PAY_UNPAID_BALANCE,
      correlationGroup: "msg_payment",
    });
  }

  if (/gift\s*card/i.test(text)) {
    collector.add({
      id: "PAY_GIFT_CARD",
      category: "Payment Risk",
      reason: "Gift card payment requested in message",
      weight: INDICATOR_WEIGHTS.PAY_GIFT_CARD,
    });
  }

  const urgencyRegex = /(?:urgent(?:ly)?|immediate(?:ly)?|expire[sd]?\s*(?:today|soon|in\s*\d+)|last\s*chance|act\s*now|don'?t\s*delay|within\s*\d+\s*(?:hour|minute|hr|min)|before\s*(?:midnight|today|deadline))/i;
  if (urgencyRegex.test(text)) {
    collector.add({
      id: "BEHAVIOR_URGENCY",
      category: "Behavior Risk",
      reason: "High-pressure urgency tactics detected in message",
      weight: INDICATOR_WEIGHTS.BEHAVIOR_URGENCY,
      evidence: matchSnippet(text, urgencyRegex),
    });
  }

  if (/your\s*account\s*(?:will\s*be|has\s*been|is)\s*(?:suspended|blocked|closed|terminated|deactivated|locked)/i.test(text)) {
    collector.add({
      id: "BEHAVIOR_ACCOUNT_THREAT",
      category: "Social Engineering",
      reason: "Account suspension threat — fear-based social engineering",
      weight: INDICATOR_WEIGHTS.BEHAVIOR_ACCOUNT_THREAT,
      correlationGroup: "fear_tactic",
    });
  }

  if (/(?:legal\s*action|police\s*(?:complaint|report)|court\s*(?:notice|order)|arrest\s*warrant|criminal\s*charges)/i.test(text)) {
    collector.add({
      id: "BEHAVIOR_LEGAL_THREAT",
      category: "Social Engineering",
      reason: "Legal or law enforcement threat used to create panic",
      weight: INDICATOR_WEIGHTS.BEHAVIOR_LEGAL_THREAT,
      correlationGroup: "fear_tactic",
    });
  }

  // Data theft
  if (/(?:otp|one\s*time\s*(?:password|pin|code)|verification\s*code|security\s*code|2fa)/i.test(text)) {
    collector.add({
      id: "DATA_OTP_REQUEST",
      category: "Data Theft Risk",
      reason: "OTP or verification code requested via message",
      weight: INDICATOR_WEIGHTS.DATA_OTP_REQUEST,
    });
  }
  if (/(?:password|pin|login|sign\s*in\s*(?:details?|credentials?))/i.test(text)) {
    collector.add({
      id: "DATA_CREDENTIALS",
      category: "Data Theft Risk",
      reason: "Login credentials requested via message",
      weight: INDICATOR_WEIGHTS.DATA_CREDENTIALS,
    });
  }
  if (/(?:(?:credit|debit)\s*card|cvv|card\s*number|expiry)/i.test(text)) {
    collector.add({
      id: "DATA_CARD_DETAILS",
      category: "Data Theft Risk",
      reason: "Card details requested via message",
      weight: INDICATOR_WEIGHTS.DATA_CARD_DETAILS,
    });
  }

  // URLs in message
  const urlPattern = /https?:\/\/[^\s<>"{}|\\^`\[\]]+/gi;
  const extractedUrls = message.match(urlPattern) || [];
  if (extractedUrls.length > 0) {
    collector.markCheckAvailable();
    if (/http:\/\/(?!localhost)/i.test(message)) {
      collector.add({
        id: "URL_INSECURE_HTTP",
        category: "URL Risk",
        reason: "Insecure HTTP link included in message",
        weight: INDICATOR_WEIGHTS.URL_INSECURE_HTTP,
      });
    }
    if (/(?:bit\.ly|tinyurl|t\.co|is\.gd|goo\.gl|ow\.ly|short\.to|cutt\.ly|rb\.gy|tiny\.cc)\//i.test(message)) {
      collector.add({
        id: "URL_SHORTENER",
        category: "URL Risk",
        reason: "URL shortener detected — conceals destination",
        weight: INDICATOR_WEIGHTS.URL_SHORTENER,
      });
    }
    if (extractedUrls.some((u) => /\.(?:xyz|top|site|work|click|loan|buzz|gq|ml|tk|cf|ga|icu)\b/i.test(u))) {
      collector.add({
        id: "URL_SUSPICIOUS_TLD",
        category: "URL Risk",
        reason: "Link to suspicious top-level domain found in message",
        weight: INDICATOR_WEIGHTS.URL_SUSPICIOUS_TLD,
      });
    }
  }

  // Sender email check
  if (senderEmail) {
    const emailDom = extractEmailDomain(senderEmail);
    if (isDisposableEmail(emailDom)) {
      collector.add({
        id: "COMM_DISPOSABLE_EMAIL",
        category: "Communication Risk",
        reason: `Sender uses a disposable email domain (${emailDom})`,
        weight: INDICATOR_WEIGHTS.COMM_DISPOSABLE_EMAIL,
      });
    }
  }

  // Brand impersonation in message
  if (/(?:amazon|google|microsoft|apple|meta|facebook|flipkart|paytm|phonepe|razorpay|hdfc|sbi|icici|axis|rbi|irctc)\s*(?:team|support|customer\s*(?:care|service)|helpdesk)/i.test(text)) {
    collector.add({
      id: "ID_BRAND_IMPERSONATION",
      category: "Identity Risk",
      reason: "Message claims to represent a major brand or bank — verify independently",
      weight: INDICATOR_WEIGHTS.ID_BRAND_IMPERSONATION,
    });
  }

  return collector.finalize();
};

// ═══════════════════════════════════════════════
// 3. PAYMENT SCAM SCANNER
// ═══════════════════════════════════════════════

const analyzePayment = (paymentData = {}) => {
  const text = `${paymentData.requestText || ""} ${paymentData.amount || ""} ${paymentData.reason || ""} ${paymentData.method || ""} ${paymentData.senderInfo || ""}`.toLowerCase();
  const collector = new SignalCollector(4);
  if (paymentData.requestText) collector.markCheckAvailable();
  if (paymentData.amount) collector.markCheckAvailable();
  if (paymentData.reason) collector.markCheckAvailable();
  if (paymentData.method) collector.markCheckAvailable();

  if (/(?:registration|enrollment|joining|membership|activation)\s*(?:fee|charge|payment)/i.test(text)) {
    collector.add({
      id: "PAY_REGISTRATION_FEE",
      category: "Payment Risk",
      reason: "Upfront registration or enrollment fee requested",
      weight: INDICATOR_WEIGHTS.PAY_REGISTRATION_FEE,
      correlationGroup: "upfront_fee",
    });
  }
  if (/(?:processing|admin|documentation|verification|background\s*check)\s*(?:fee|charge|cost)/i.test(text)) {
    collector.add({
      id: "PAY_ADMIN_FEE",
      category: "Payment Risk",
      reason: "Processing or administrative fee demanded",
      weight: INDICATOR_WEIGHTS.PAY_ADMIN_FEE,
      correlationGroup: "upfront_fee",
    });
  }
  if (/(?:badge|id\s*card|identity\s*card|access\s*card)\s*(?:fee|charge|cost|payment)/i.test(text)) {
    collector.add({
      id: "PAY_ID_CARD_FEE",
      category: "Payment Risk",
      reason: "Badge or ID card fee requested",
      weight: INDICATOR_WEIGHTS.PAY_ID_CARD_FEE,
      correlationGroup: "upfront_fee",
    });
  }
  if (/(?:security|refundable)\s*(?:deposit|amount)|caution\s*money/i.test(text)) {
    collector.add({
      id: "PAY_SECURITY_DEPOSIT",
      category: "Payment Risk",
      reason: "Security deposit requested — commonly non-refundable in scams",
      weight: INDICATOR_WEIGHTS.PAY_SECURITY_DEPOSIT,
      correlationGroup: "upfront_fee",
    });
  }
  if (/(?:laptop|equipment|device|uniform|kit)\s*(?:deposit|fee|charge|payment|cost)/i.test(text)) {
    collector.add({
      id: "PAY_EQUIPMENT_DEPOSIT",
      category: "Payment Risk",
      reason: "Equipment deposit or kit purchase required before starting",
      weight: INDICATOR_WEIGHTS.PAY_EQUIPMENT_DEPOSIT,
      correlationGroup: "upfront_fee",
    });
  }

  if (/gift\s*card/i.test(text)) {
    collector.add({
      id: "PAY_GIFT_CARD",
      category: "Payment Risk",
      reason: "Gift card payment requested — definitive advance-fee scam indicator",
      weight: INDICATOR_WEIGHTS.PAY_GIFT_CARD,
    });
  }
  if (/(?:crypto|bitcoin|btc|usdt|ethereum|eth|wallet\s*address)/i.test(text)) {
    collector.add({
      id: "PAY_CRYPTO",
      category: "Payment Risk",
      reason: "Cryptocurrency payment — irreversible and untraceable",
      weight: INDICATOR_WEIGHTS.PAY_CRYPTO,
    });
  }
  if (/(?:upi|gpay|paytm|phonepe|google\s*pay|zelle|venmo|cashapp|cash\s*app)/i.test(text)) {
    collector.add({
      id: "PAY_PERSONAL_PLATFORM",
      category: "Payment Risk",
      reason: "Personal payment app requested for corporate/employment transaction",
      weight: INDICATOR_WEIGHTS.PAY_PERSONAL_PLATFORM,
    });
  }
  if (/personal\s*(?:account|bank)|direct\s*(?:transfer|deposit\s*to\s*(?:my|personal))/i.test(text)) {
    collector.add({
      id: "PAY_PERSONAL_BANK",
      category: "Payment Risk",
      reason: "Payment directed to personal account instead of corporate entity",
      weight: INDICATOR_WEIGHTS.PAY_PERSONAL_BANK,
    });
  }

  if (/(?:100%|fully|completely)\s*(?:refundable|refund)|(?:refund|money\s*back)\s*(?:after|upon|once|when)\s*(?:joining|starting|completing)/i.test(text)) {
    collector.add({
      id: "PAY_REFUND_BAIT",
      category: "Behavior Risk",
      reason: "Guaranteed or conditional refund promise used to lower resistance",
      weight: INDICATOR_WEIGHTS.PAY_REFUND_BAIT,
    });
  }

  if (/(?:pay\s*(?:now|today|immediately|before|within)|deadline\s*(?:for|to)\s*pay|last\s*(?:date|chance)\s*(?:for|to)\s*pay)/i.test(text)) {
    collector.add({
      id: "PAY_URGENT_DEADLINE",
      category: "Behavior Risk",
      reason: "Urgent payment deadline creates artificial pressure",
      weight: INDICATOR_WEIGHTS.PAY_URGENT_DEADLINE,
    });
  }

  return collector.finalize();
};

// ═══════════════════════════════════════════════
// 4. RECRUITER SCANNER
// ═══════════════════════════════════════════════

const analyzeRecruiter = (recruiterData = {}) => {
  const name = (recruiterData.name || "").trim();
  const email = (recruiterData.email || "").trim().toLowerCase();
  const company = (recruiterData.company || "").trim().toLowerCase();
  const phone = (recruiterData.phone || "").trim();
  const profileUrl = (recruiterData.profileUrl || "").trim().toLowerCase();
  const text = `${name} ${email} ${company} ${phone} ${profileUrl}`.toLowerCase();

  const collector = new SignalCollector(5);
  if (name) collector.markCheckAvailable();
  if (email) collector.markCheckAvailable();
  if (company) collector.markCheckAvailable();
  if (phone) collector.markCheckAvailable();
  if (profileUrl) collector.markCheckAvailable();

  if (email) {
    const emailDomain = extractEmailDomain(email);
    if (isDisposableEmail(emailDomain)) {
      collector.add({
        id: "COMM_DISPOSABLE_EMAIL",
        category: "Identity Risk",
        reason: `Recruiter uses a disposable email provider (${emailDomain})`,
        weight: INDICATOR_WEIGHTS.COMM_DISPOSABLE_EMAIL,
        correlationGroup: "recruiter_email",
        evidence: email,
      });
    } else if (isFreeEmailDomain(emailDomain)) {
      collector.add({
        id: "COMM_FREE_EMAIL_RECRUITER",
        category: "Identity Risk",
        reason: `Recruiter using free public email service (${emailDomain}) instead of corporate domain`,
        weight: INDICATOR_WEIGHTS.COMM_FREE_EMAIL_RECRUITER,
        correlationGroup: "recruiter_email",
        evidence: email,
      });
    } else if (company && company.length > 2 && emailDomain) {
      const normalizedCompany = company
        .replace(/\b(?:inc|ltd|llc|pvt|co|corp|corporation|limited|private|group|solutions|technologies|tech|services)\b/gi, "")
        .replace(/[^a-z0-9]/g, "");
      const normalizedDomain = emailDomain.split(".")[0].replace(/[^a-z0-9]/g, "");
      if (normalizedCompany.length > 3 && normalizedDomain.length > 3 &&
          !normalizedDomain.includes(normalizedCompany) && !normalizedCompany.includes(normalizedDomain)) {
        collector.add({
          id: "COMM_DOMAIN_MISMATCH",
          category: "Identity Risk",
          reason: `Email domain (${emailDomain}) does not match stated company (${recruiterData.company})`,
          weight: INDICATOR_WEIGHTS.COMM_DOMAIN_MISMATCH,
          correlationGroup: "recruiter_email",
          evidence: `${emailDomain} vs ${recruiterData.company}`,
        });
      }
    }
  }

  if (!company) {
    collector.add({
      id: "COMPANY_MISSING",
      category: "Company Risk",
      reason: "No company affiliation provided",
      weight: 16,
    });
  }

  if (!email && !profileUrl) {
    collector.add({
      id: "IDENTITY_NO_CONTACT",
      category: "Identity Risk",
      reason: "No verifiable contact email or profile link provided",
      weight: 14,
    });
  }

  if (profileUrl) {
    if (profileUrl.includes("linkedin.com")) {
      if (!/linkedin\.com\/in\/[a-z0-9\-_%]+/i.test(profileUrl)) {
        collector.add({
          id: "ID_MALFORMED_PROFILE",
          category: "Identity Risk",
          reason: "LinkedIn profile URL appears malformed or is not a personal /in/ profile",
          weight: INDICATOR_WEIGHTS.ID_MALFORMED_PROFILE,
        });
      }
    } else if (!profileUrl.includes("naukri") && !profileUrl.includes("indeed")) {
      collector.add({
        id: "ID_NON_PRO_PROFILE",
        category: "Identity Risk",
        reason: "Profile URL is not from a recognized professional networking platform",
        weight: INDICATOR_WEIGHTS.ID_NON_PRO_PROFILE,
      });
    }
  }

  if (/(?:whatsapp|telegram|signal)\s*(?:only|exclusively|directly)/i.test(text)) {
    collector.add({
      id: "COMM_IM_EXCLUSIVE",
      category: "Communication Risk",
      reason: "Recruiter restricts communication to informal messaging platform",
      weight: INDICATOR_WEIGHTS.COMM_IM_EXCLUSIVE,
    });
  }

  if (phone) {
    const digitsOnly = phone.replace(/[^0-9]/g, "");
    if (digitsOnly.length > 0 && digitsOnly.length < 7) {
      collector.add({
        id: "ID_SHORT_PHONE",
        category: "Identity Risk",
        reason: "Phone number appears too short to be valid",
        weight: INDICATOR_WEIGHTS.ID_SHORT_PHONE,
      });
    }
  }

  return collector.finalize();
};

// ═══════════════════════════════════════════════
// 5. URL SCANNER (Structural Analysis)
// ═══════════════════════════════════════════════

const analyzeUrl = (urlData = {}) => {
  const rawUrl = (urlData.url || "").trim();
  const url = rawUrl.toLowerCase();
  const collector = new SignalCollector(8);

  if (!url) {
    return collector.finalize();
  }
  collector.markCheckAvailable(2);

  if (url.startsWith("http://") && !url.startsWith("http://localhost")) {
    collector.add({
      id: "URL_INSECURE_HTTP",
      category: "URL Risk",
      reason: "Insecure HTTP protocol — no encryption for data in transit",
      weight: INDICATOR_WEIGHTS.URL_INSECURE_HTTP,
    });
  }

  const shorteners = ["bit.ly", "tinyurl.com", "t.co", "is.gd", "goo.gl", "ow.ly", "short.to", "cutt.ly", "rb.gy", "tiny.cc", "shorturl.at"];
  for (const shortener of shorteners) {
    if (url.includes(shortener)) {
      collector.add({
        id: "URL_SHORTENER",
        category: "URL Risk",
        reason: `URL shortener detected (${shortener}) — hides true destination`,
        weight: INDICATOR_WEIGHTS.URL_SHORTENER,
        evidence: shortener,
      });
      break;
    }
  }

  let parsedUrl;
  try {
    let normalizedUrl = rawUrl;
    if (!normalizedUrl.match(/^https?:\/\//i)) {
      normalizedUrl = "https://" + normalizedUrl;
    }
    parsedUrl = new URL(normalizedUrl);
  } catch {
    collector.add({
      id: "URL_MALFORMED",
      category: "URL Risk",
      reason: "URL is malformed and cannot be parsed",
      weight: INDICATOR_WEIGHTS.URL_MALFORMED,
    });
    return collector.finalize();
  }

  collector.markCheckAvailable(6);
  const hostname = parsedUrl.hostname.toLowerCase();
  const pathname = parsedUrl.pathname.toLowerCase();
  const fullUrl = parsedUrl.href;
  const subdomainParts = hostname.split(".");
  const domainWithoutTld = subdomainParts.slice(0, -1).join(".");

  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
    collector.add({
      id: "URL_RAW_IP",
      category: "URL Risk",
      reason: "Raw IP address used instead of registered domain name",
      weight: INDICATOR_WEIGHTS.URL_RAW_IP,
      evidence: hostname,
    });
  }

  const suspiciousTlds = [".xyz", ".top", ".site", ".work", ".click", ".loan", ".buzz", ".gq", ".ml", ".tk", ".cf", ".ga", ".cam", ".monster", ".icu", ".rest", ".surf", ".bar"];
  const matchedTld = suspiciousTlds.find((tld) => hostname.endsWith(tld));
  if (matchedTld) {
    collector.add({
      id: "URL_SUSPICIOUS_TLD",
      category: "URL Risk",
      reason: `Suspicious top-level domain (${matchedTld}) frequently abused for phishing`,
      weight: INDICATOR_WEIGHTS.URL_SUSPICIOUS_TLD,
      evidence: matchedTld,
    });
  }

  if (subdomainParts.length > 4) {
    collector.add({
      id: "URL_EXCESSIVE_SUBDOMAINS",
      category: "URL Risk",
      reason: `Excessive subdomains (${subdomainParts.length - 2} levels) used to obscure true domain`,
      weight: INDICATOR_WEIGHTS.URL_EXCESSIVE_SUBDOMAINS,
    });
  }

  if (fullUrl.length > 200) {
    collector.add({
      id: "URL_LONG_LENGTH",
      category: "URL Risk",
      reason: `Unusually long URL (${fullUrl.length} characters)`,
      weight: INDICATOR_WEIGHTS.URL_LONG_LENGTH,
    });
  }

  if (url.includes("@")) {
    collector.add({
      id: "URL_AT_SYMBOL",
      category: "URL Risk",
      reason: "URL contains @ symbol — can mask actual destination host",
      weight: INDICATOR_WEIGHTS.URL_AT_SYMBOL,
    });
  }

  if (/%25|%2f%2f|%3a%2f%2f/i.test(url)) {
    collector.add({
      id: "URL_DOUBLE_ENCODING",
      category: "URL Risk",
      reason: "Double URL encoding detected — obfuscation technique",
      weight: INDICATOR_WEIGHTS.URL_DOUBLE_ENCODING,
    });
  }

  const hyphenCount = (domainWithoutTld.match(/-/g) || []).length;
  if (hyphenCount >= 3) {
    collector.add({
      id: "URL_EXCESSIVE_HYPHENS",
      category: "URL Risk",
      reason: `Excessive hyphens in domain (${hyphenCount})`,
      weight: INDICATOR_WEIGHTS.URL_EXCESSIVE_HYPHENS,
    });
  }

  const sensitivePathKeywords = ["login", "signin", "sign-in", "verify", "account", "update", "secure", "confirm", "banking", "payment", "wallet", "password", "reset", "auth"];
  const pathMatches = sensitivePathKeywords.filter((kw) => pathname.includes(kw) || hostname.includes(kw));
  if (pathMatches.length >= 2) {
    collector.add({
      id: "URL_SENSITIVE_KEYWORDS",
      category: "URL Risk",
      reason: `Multiple credential-harvesting keywords in URL (${pathMatches.join(", ")})`,
      weight: INDICATOR_WEIGHTS.URL_SENSITIVE_KEYWORDS,
      evidence: pathMatches.join(", "),
    });
  }

  const knownBrands = [
    { name: "google", pattern: /g[o0]{2}gle|go{2,}gle|g00gle/i, official: ["google.com", "google.co.in", "googleapis.com", "gstatic.com"] },
    { name: "amazon", pattern: /amaz[o0]n|amazo{2,}n|amaz0n/i, official: ["amazon.com", "amazon.in", "amazon.co.uk", "amazonaws.com"] },
    { name: "microsoft", pattern: /m[i1]crosoft|micr[o0]soft|microsft/i, official: ["microsoft.com", "live.com", "outlook.com", "office.com"] },
    { name: "apple", pattern: /app[l1]e|aple|applle/i, official: ["apple.com", "icloud.com"] },
    { name: "paypal", pattern: /paypa[l1]|paypall|paypa1/i, official: ["paypal.com"] },
    { name: "linkedin", pattern: /l[i1]nked[i1]n|linkediin|1inkedin/i, official: ["linkedin.com"] },
    { name: "flipkart", pattern: /fl[i1]pkart|flipkar7/i, official: ["flipkart.com"] },
    { name: "hdfc", pattern: /hdfc/i, official: ["hdfcbank.com", "hdfc.com"] },
    { name: "sbi", pattern: /\bsbi\b|onlinesbi/i, official: ["sbi.co.in", "onlinesbi.com", "onlinesbi.sbi"] },
    { name: "icici", pattern: /icici/i, official: ["icicibank.com", "icici.com"] },
  ];

  for (const brand of knownBrands) {
    if (brand.pattern.test(hostname)) {
      const isOfficial = brand.official.some((d) => hostname === d || hostname.endsWith("." + d));
      if (!isOfficial) {
        collector.add({
          id: "URL_BRAND_IMPERSONATION",
          category: "URL Risk",
          reason: `Possible ${brand.name.charAt(0).toUpperCase() + brand.name.slice(1)} brand impersonation — domain is not official`,
          weight: INDICATOR_WEIGHTS.URL_BRAND_IMPERSONATION,
          evidence: hostname,
        });
        break;
      }
    }
  }

  if (hostname.includes("xn--")) {
    collector.add({
      id: "URL_PUNYCODE",
      category: "URL Risk",
      reason: "Internationalized domain name (punycode) — can visually impersonate legitimate domains",
      weight: INDICATOR_WEIGHTS.URL_PUNYCODE,
    });
  }

  if (/[0-9]/.test(domainWithoutTld) && /[a-z]/.test(domainWithoutTld) && domainWithoutTld.length > 5) {
    const numCount = (domainWithoutTld.match(/[0-9]/g) || []).length;
    if (numCount >= 2 && /[a-z][0-9]|[0-9][a-z]/i.test(domainWithoutTld)) {
      collector.add({
        id: "URL_HOMOGLYPH_DIGITS",
        category: "URL Risk",
        reason: "Domain contains letter-number substitutions — possible typosquatting",
        weight: INDICATOR_WEIGHTS.URL_HOMOGLYPH_DIGITS,
      });
    }
  }

  return collector.finalize({
    urlAnalysis: {
      hostname,
      protocol: parsedUrl.protocol,
      path: pathname,
      subdomainCount: Math.max(0, subdomainParts.length - 2),
      urlLength: fullUrl.length,
      hasHttps: parsedUrl.protocol === "https:",
    },
  });
};

const calculateRisk = (description) => {
  if (typeof description === "object" && description !== null) {
    return analyzeJob(description);
  }
  return analyzeJob({ description: String(description || "") });
};

module.exports = calculateRisk;
module.exports.getRiskLevel = getRiskLevel;
module.exports.INDICATOR_WEIGHTS = INDICATOR_WEIGHTS;
module.exports.RISK_THRESHOLDS = RISK_THRESHOLDS;
module.exports.analyzeJob = analyzeJob;
module.exports.analyzeMessage = analyzeMessage;
module.exports.analyzePayment = analyzePayment;
module.exports.analyzeRecruiter = analyzeRecruiter;
module.exports.analyzeUrl = analyzeUrl;
