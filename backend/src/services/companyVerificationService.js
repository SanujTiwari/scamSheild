/**
 * ScamShield Company Verification Service
 * Performs real DNS, SSL/TLS, RDAP domain age, email-domain consistency,
 * database registry lookup, and Indian MCA CIN format verification.
 *
 * Rules:
 * - Never fabricates registry matches.
 * - Never marks a company as "Verified" solely because its website exists.
 * - Clearly separates verifiedIndicators, suspiciousIndicators, unavailableChecks, and status.
 */

const pool = require("../config/db");
const {
  extractDomain,
  checkDnsRecords,
  checkSslCertificate,
  checkWhoisRdap,
  detectTyposquatting,
  checkUrlHaus,
} = require("./urlIntelligenceService");
const {
  extractEmailDomain,
  isDisposableEmail,
  isFreeEmailDomain,
} = require("../data/disposableDomains");

// Indian Ministry of Corporate Affairs (MCA) 21-character Corporate Identity Number (CIN)
const CIN_REGEX = /^([LU])(\d{5})([A-Z]{2})(\d{4})([A-Z]{3})(\d{6})$/;

const parseCin = (cin) => {
  if (!cin || typeof cin !== "string") return null;
  const cleaned = cin.trim().toUpperCase();
  const match = cleaned.match(CIN_REGEX);
  if (!match) return { validFormat: false, cin: cleaned };
  return {
    validFormat: true,
    cin: cleaned,
    listingStatus: match[1] === "L" ? "Listed" : "Unlisted",
    industryCode: match[2],
    stateCode: match[3],
    incorporationYear: parseInt(match[4], 10),
    companyType: match[5],
    registrationNumber: match[6],
    mcaPortalUrl: "https://www.mca.gov.in/mcafoportal/viewCompanyMasterData.do",
  };
};

const verifyCompany = async ({ companyName, website, recruiterEmail, cin }) => {
  const lastChecked = new Date().toISOString();
  const name = (companyName || "").trim();
  const domain = website ? extractDomain(website) : "";
  const emailDomain = recruiterEmail ? extractEmailDomain(recruiterEmail) : "";

  if (!name && !domain && !cin) {
    return {
      companyName: "Unknown",
      website: "",
      status: "Insufficient Information",
      riskScore: 0,
      verifiedIndicators: [],
      suspiciousIndicators: [],
      unavailableChecks: [{ source: "Input", reason: "No company name, website, or CIN provided" }],
      limitations: ["Provide a company name, website domain, or CIN to run verification checks."],
      lastChecked,
      details: "Insufficient information provided for verification.",
    };
  }

  const verifiedIndicators = [];
  const suspiciousIndicators = [];
  const unavailableChecks = [];
  const limitations = [
    "Domain ownership and SSL validity confirm technical infrastructure, not legal business legitimacy.",
  ];

  let riskScore = 0;
  let registryMatch = null;

  try {
    // 1. Check ScamShield internal company registry (Postgres)
    if (name || domain) {
      const dbQuery = await pool.query(
        `SELECT * FROM companies
         WHERE ($1 <> '' AND LOWER(name) = LOWER($1))
            OR ($2 <> '' AND website IS NOT NULL AND LOWER(website) LIKE $3)
         LIMIT 1`,
        [name, domain, `%${domain}%`]
      );
      if (dbQuery.rows.length > 0) {
        registryMatch = dbQuery.rows[0];
        if (registryMatch.verification_status === "Verified") {
          verifiedIndicators.push({
            source: "ScamShield Registry",
            detail: `Matched verified company record: ${registryMatch.name}`,
          });
        } else if (registryMatch.verification_status === "Flagged" || registryMatch.verification_status === "Suspicious") {
          riskScore += 35;
          suspiciousIndicators.push({
            source: "ScamShield Registry",
            severity: "High",
            detail: `Company is flagged in ScamShield registry (${registryMatch.verification_status})`,
          });
        }
      }
    }

    // 2. Check Indian MCA CIN if provided
    let cinInfo = null;
    if (cin && cin.trim()) {
      cinInfo = parseCin(cin);
      if (cinInfo.validFormat) {
        verifiedIndicators.push({
          source: "MCA CIN Format Check",
          detail: `Valid 21-char CIN format (${cinInfo.listingStatus}, ${cinInfo.stateCode}, incorporated ${cinInfo.incorporationYear})`,
        });
        limitations.push(
          "MCA CIN structure is valid, but live MCA21 Master Data requires manual lookup on mca.gov.in (no public unauthenticated JSON API)."
        );
      } else {
        riskScore += 20;
        suspiciousIndicators.push({
          source: "MCA CIN Format Check",
          severity: "Medium",
          detail: "Provided CIN does not match the official 21-character Indian MCA CIN format",
        });
      }
    } else {
      unavailableChecks.push({
        source: "MCA Corporate Registry",
        reason: "No CIN provided; live MCA21 lookup requires manual verification on mca.gov.in",
      });
    }

    // 3. Check Recruiter Email vs Company Domain
    if (emailDomain) {
      if (isDisposableEmail(emailDomain)) {
        riskScore += 35;
        suspiciousIndicators.push({
          source: "Email Domain Check",
          severity: "Critical",
          detail: `Recruiter email uses a known disposable email provider (${emailDomain})`,
        });
      } else if (isFreeEmailDomain(emailDomain)) {
        riskScore += 20;
        suspiciousIndicators.push({
          source: "Email Domain Check",
          severity: "Medium",
          detail: `Recruiter email uses a free public webmail domain (${emailDomain}) rather than a corporate domain`,
        });
      } else if (domain) {
        const cleanSite = domain.replace(/^www\./, "");
        if (emailDomain === cleanSite || emailDomain.endsWith(`.${cleanSite}`)) {
          verifiedIndicators.push({
            source: "Email-Domain Consistency",
            detail: `Recruiter email domain (${emailDomain}) matches company website (${cleanSite})`,
          });
        } else {
          riskScore += 25;
          suspiciousIndicators.push({
            source: "Email-Domain Consistency",
            severity: "High",
            detail: `Recruiter email domain (${emailDomain}) does not match company website (${cleanSite})`,
          });
        }
      }
    }

    // 4. Live Domain Technical & Threat Intelligence Checks
    let dnsResult = null;
    let sslResult = null;
    let rdapResult = null;
    let urlHausResult = null;

    if (domain) {
      if (isFreeEmailDomain(domain) || isDisposableEmail(domain)) {
        riskScore += 30;
        suspiciousIndicators.push({
          source: "Domain Check",
          severity: "High",
          detail: `Webmail/disposable provider (${domain}) submitted as corporate website`,
        });
      }

      if (/\.(?:xyz|top|site|work|click|loan|buzz|gq|ml|tk|cf|ga|icu)$/i.test(domain)) {
        riskScore += 18;
        suspiciousIndicators.push({
          source: "Domain TLD Check",
          severity: "Medium",
          detail: `Website uses a high-risk top-level domain (.${domain.split(".").pop()})`,
        });
      }

      const typo = detectTyposquatting(domain);
      if (typo.suspicious) {
        riskScore += 30;
        suspiciousIndicators.push({
          source: "Typosquatting Detector",
          severity: "High",
          detail: typo.reason,
        });
      }

      [dnsResult, sslResult, rdapResult, urlHausResult] = await Promise.all([
        checkDnsRecords(domain),
        checkSslCertificate(domain),
        checkWhoisRdap(domain),
        checkUrlHaus(`https://${domain}`, domain),
      ]);

      // DNS
      if (dnsResult.available) {
        if (dnsResult.resolves) {
          verifiedIndicators.push({
            source: "DNS Records",
            detail: `Active DNS A/AAAA records (${dnsResult.a.length + dnsResult.aaaa.length} IP(s)), MX: ${dnsResult.hasMx ? "Yes" : "No"}, SPF: ${dnsResult.hasSpf ? "Yes" : "No"}, DMARC: ${dnsResult.hasDmarc ? "Yes" : "No"}`,
          });
        } else {
          riskScore += 20;
          suspiciousIndicators.push({
            source: "DNS Records",
            severity: "High",
            detail: "Company domain does not resolve to any active IP address",
          });
        }
      } else {
        unavailableChecks.push({ source: "DNS Records", reason: dnsResult.reason });
      }

      // SSL/TLS
      if (sslResult.available) {
        if (sslResult.valid) {
          verifiedIndicators.push({
            source: "SSL/TLS Certificate",
            detail: `Valid HTTPS certificate issued by ${sslResult.issuer}${sslResult.daysRemaining !== null ? ` (${sslResult.daysRemaining}d remaining)` : ""}`,
          });
        } else {
          riskScore += 20;
          suspiciousIndicators.push({
            source: "SSL/TLS Certificate",
            severity: "High",
            detail: `SSL certificate invalid or missing (${sslResult.authorizationError || sslResult.reason || "untrusted"})`,
          });
        }
      } else {
        unavailableChecks.push({ source: "SSL/TLS Certificate", reason: sslResult.reason });
      }

      // RDAP
      if (rdapResult.available) {
        if (rdapResult.domainAgeDays !== null) {
          if (rdapResult.domainAgeDays < 30) {
            riskScore += 25;
            suspiciousIndicators.push({
              source: "WHOIS / RDAP",
              severity: "High",
              detail: `Domain registered only ${rdapResult.domainAgeDays} day(s) ago`,
            });
          } else if (rdapResult.domainAgeDays < 180) {
            riskScore += 10;
            suspiciousIndicators.push({
              source: "WHOIS / RDAP",
              severity: "Medium",
              detail: `Relatively new domain (${rdapResult.domainAgeDays} days old)`,
            });
          } else {
            verifiedIndicators.push({
              source: "WHOIS / RDAP",
              detail: `Domain registered ${rdapResult.domainAgeDays} days ago${rdapResult.registrar ? ` via ${rdapResult.registrar}` : ""}`,
            });
          }
        }
      } else {
        unavailableChecks.push({ source: "WHOIS / RDAP", reason: rdapResult.reason });
      }

      // URLhaus
      if (urlHausResult.available) {
        if (urlHausResult.isThreat) {
          riskScore += 45;
          suspiciousIndicators.push({
            source: "URLhaus (abuse.ch)",
            severity: "Critical",
            detail: "Company domain/host is flagged in URLhaus malware database",
          });
        } else {
          verifiedIndicators.push({
            source: "URLhaus (abuse.ch)",
            detail: "Not listed in URLhaus active malware/phishing feed",
          });
        }
      } else {
        unavailableChecks.push({ source: "URLhaus (abuse.ch)", reason: urlHausResult.reason });
      }
    } else {
      unavailableChecks.push({
        source: "Website / Domain Checks",
        reason: "No website URL or domain provided",
      });
    }

    const clampedScore = Math.min(100, riskScore);

    // Status determination: NEVER mark "Verified" just because website exists
    let status = "Inconclusive / Unverified";
    if (clampedScore >= 50 || suspiciousIndicators.some((s) => s.severity === "Critical")) {
      status = "Suspicious";
    } else if (registryMatch && registryMatch.verification_status === "Verified" && suspiciousIndicators.length === 0) {
      status = "Verified Registry Match";
    } else if (suspiciousIndicators.length > 0) {
      status = "Caution Advised";
    }

    const summary =
      status === "Verified Registry Match"
        ? `Matched verified ScamShield registry record with ${verifiedIndicators.length} supporting technical checks.`
        : status === "Suspicious"
          ? `Detected ${suspiciousIndicators.length} suspicious indicator(s). Do not trust without independent verification.`
          : `Technical checks completed (${verifiedIndicators.length} positive, ${suspiciousIndicators.length} warning). Legal registration is not confirmed solely by website presence.`;

    return {
      companyName: registryMatch?.name || name || domain || "Unknown",
      website: domain || website || "",
      recruiterEmail: recruiterEmail || "",
      cin: cinInfo,
      status,
      riskScore: clampedScore,
      verifiedIndicators,
      suspiciousIndicators,
      unavailableChecks,
      limitations,
      lastChecked,
      details: summary,
      technicalDetails: {
        dns: dnsResult,
        ssl: sslResult,
        rdap: rdapResult,
      },
    };
  } catch (error) {
    console.error("Company verification service error:", error);
    return {
      companyName: name || "Unknown",
      website: domain || website || "",
      status: "Inconclusive / Unverified",
      riskScore: 0,
      verifiedIndicators,
      suspiciousIndicators,
      unavailableChecks: [...unavailableChecks, { source: "Verification Service", reason: error.message }],
      limitations,
      lastChecked,
      details: "Verification lookup encountered a service error.",
    };
  }
};

module.exports = { verifyCompany, parseCin };
