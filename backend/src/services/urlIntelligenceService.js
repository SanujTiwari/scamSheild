/**
 * ScamShield URL & Domain Intelligence Service
 * Real external threat intelligence, DNS, SSL/TLS, RDAP, and SSRF-safe redirect analysis.
 *
 * Sources integrated:
 * - Google Safe Browsing Lookup API v4 (optional API key)
 * - VirusTotal Community API v3 (optional API key)
 * - URLhaus API by abuse.ch (free, no key required)
 * - OpenPhish Public Feed + optional PhishTank API
 * - DNS Resolution (A, AAAA, MX, TXT/SPF/DMARC via Node dns.promises)
 * - SSL/TLS Certificate Validation (via Node tls)
 * - WHOIS / RDAP (via rdap.org)
 * - SSRF-safe Redirect Chain Inspection
 * - Typosquatting & Brand Impersonation Similarity Detection
 *
 * Never fabricates responses. Clearly distinguishes verified, suspicious, unavailable, and inconclusive checks.
 */

const dns = require("dns").promises;
const net = require("net");
const tls = require("tls");
const pool = require("../config/db");

// ─── Cache TTLs ───
const OPENPHISH_TTL_MS = 60 * 60 * 1000; // 1 hour
let openPhishCache = { urls: null, domains: null, fetchedAt: 0 };

// ─── Known High-Value Brands for Typosquatting Check ───
const TARGET_BRANDS = [
  { name: "google", domains: ["google.com", "accounts.google.com", "careers.google.com"] },
  { name: "microsoft", domains: ["microsoft.com", "careers.microsoft.com", "login.microsoftonline.com"] },
  { name: "amazon", domains: ["amazon.com", "amazon.in", "amazon.jobs"] },
  { name: "apple", domains: ["apple.com", "jobs.apple.com"] },
  { name: "meta", domains: ["meta.com", "facebook.com", "metacareers.com"] },
  { name: "linkedin", domains: ["linkedin.com"] },
  { name: "paypal", domains: ["paypal.com"] },
  { name: "netflix", domains: ["netflix.com"] },
  { name: "flipkart", domains: ["flipkart.com"] },
  { name: "paytm", domains: ["paytm.com"] },
  { name: "phonepe", domains: ["phonepe.com"] },
  { name: "razorpay", domains: ["razorpay.com"] },
  { name: "infosys", domains: ["infosys.com"] },
  { name: "tcs", domains: ["tcs.com"] },
  { name: "wipro", domains: ["wipro.com"] },
  { name: "accenture", domains: ["accenture.com"] },
  { name: "deloitte", domains: ["deloitte.com"] },
  { name: "sbi", domains: ["onlinesbi.sbi", "sbi.co.in"] },
  { name: "hdfc", domains: ["hdfcbank.com"] },
  { name: "icici", domains: ["icicibank.com"] },
  { name: "naukri", domains: ["naukri.com"] },
  { name: "indeed", domains: ["indeed.com"] },
];

// ═══════════════════════════════════════════════
// URL Parsing & SSRF-Safety Helpers
// ═══════════════════════════════════════════════

const normalizeUrl = (urlString) => {
  if (!urlString || typeof urlString !== "string") return null;
  let normalized = urlString.trim();
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = "https://" + normalized;
  }
  try {
    const parsed = new URL(normalized);
    if (!["http:", "https:"].includes(parsed.protocol)) return null;
    return parsed;
  } catch {
    return null;
  }
};

const extractDomain = (urlString) => {
  const parsed = normalizeUrl(urlString);
  if (parsed) return parsed.hostname.toLowerCase();
  const cleaned = String(urlString || "")
    .replace(/^(https?:\/\/)?(www\.)?/i, "")
    .split("/")[0]
    .split("?")[0]
    .split("#")[0];
  return cleaned.toLowerCase();
};

const isPrivateOrReservedIp = (ip) => {
  if (!ip) return true;
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    const [a, b] = parts;
    if (a === 0) return true; // 0.0.0.0/8
    if (a === 10) return true; // 10.0.0.0/8
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 CGNAT
    if (a === 127) return true; // 127.0.0.0/8 loopback
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local / cloud metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
    if (a === 192 && b === 168) return true; // 192.168.0.0/16
    if (a === 192 && b === 0 && parts[2] === 2) return true; // TEST-NET-1
    if (a >= 224) return true; // Multicast & reserved
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === "::1" || lower === "::") return true;
    if (lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;
    if (lower.startsWith("::ffff:")) {
      return isPrivateOrReservedIp(lower.replace("::ffff:", ""));
    }
    return false;
  }
  return true;
};

const resolveAndValidateHost = async (hostname) => {
  if (!hostname) return { safe: false, reason: "Empty hostname" };
  const lower = hostname.toLowerCase();
  if (lower === "localhost" || lower.endsWith(".localhost") || lower.endsWith(".local") || lower.endsWith(".internal")) {
    return { safe: false, reason: "Local or internal hostname blocked for SSRF protection" };
  }
  if (net.isIP(hostname)) {
    if (isPrivateOrReservedIp(hostname)) {
      return { safe: false, reason: "Private or reserved IP address blocked for SSRF protection" };
    }
    return { safe: true, addresses: [hostname] };
  }
  try {
    const records = await dns.lookup(hostname, { all: true });
    const addresses = records.map((r) => r.address);
    if (addresses.length === 0) {
      return { safe: false, reason: "Hostname did not resolve to any IP" };
    }
    for (const addr of addresses) {
      if (isPrivateOrReservedIp(addr)) {
        return { safe: false, reason: `Resolved IP (${addr}) is private/reserved (SSRF blocked)` };
      }
    }
    return { safe: true, addresses };
  } catch (err) {
    return { safe: false, reason: `DNS resolution failed: ${err.code || err.message}` };
  }
};

// ═══════════════════════════════════════════════
// Database Cache (24h TTL)
// ═══════════════════════════════════════════════

const getCachedIntel = async (domain) => {
  try {
    const result = await pool.query(
      `SELECT * FROM domain_intel_cache WHERE domain = $1 AND cached_at > NOW() - INTERVAL '24 hours'`,
      [domain]
    );
    if (result.rows.length > 0) {
      return result.rows[0];
    }
  } catch (err) {
    console.error("Cache lookup error:", err.message);
  }
  return null;
};

const saveCachedIntel = async (domain, safeBrowsingResult, virustotalResult, whoisResult) => {
  try {
    await pool.query(
      `INSERT INTO domain_intel_cache (domain, safe_browsing_result, virustotal_result, whois_result, cached_at)
       VALUES ($1, $2, $3, $4, NOW())
       ON CONFLICT (domain) DO UPDATE SET
         safe_browsing_result = $2,
         virustotal_result = $3,
         whois_result = $4,
         cached_at = NOW()`,
      [domain, JSON.stringify(safeBrowsingResult), JSON.stringify(virustotalResult), JSON.stringify(whoisResult)]
    );
  } catch (err) {
    console.error("Cache save error:", err.message);
  }
};

// ═══════════════════════════════════════════════
// 1. Google Safe Browsing API (Lookup API v4)
// ═══════════════════════════════════════════════

const checkGoogleSafeBrowsing = async (url) => {
  const apiKey = process.env.GOOGLE_SAFE_BROWSING_API_KEY;
  if (!apiKey) {
    return { available: false, reason: "GOOGLE_SAFE_BROWSING_API_KEY not configured" };
  }

  try {
    const response = await fetch(
      `https://safebrowsing.googleapis.com/v4/threatMatches:find?key=${apiKey}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          client: { clientId: "scamshield", clientVersion: "3.0" },
          threatInfo: {
            threatTypes: ["MALWARE", "SOCIAL_ENGINEERING", "UNWANTED_SOFTWARE", "POTENTIALLY_HARMFUL_APPLICATION"],
            platformTypes: ["ANY_PLATFORM"],
            threatEntryTypes: ["URL"],
            threatEntries: [{ url }],
          },
        }),
        signal: AbortSignal.timeout(8000),
      }
    );

    if (!response.ok) {
      return { available: false, reason: `Safe Browsing API returned HTTP ${response.status}` };
    }

    const data = await response.json();
    const matches = data.matches || [];

    return {
      available: true,
      isThreat: matches.length > 0,
      threats: matches.map((m) => ({
        type: m.threatType,
        platform: m.platformType,
      })),
      threatCount: matches.length,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return { available: false, reason: err.message };
  }
};

// ═══════════════════════════════════════════════
// 2. VirusTotal API (v3 Community)
// ═══════════════════════════════════════════════

const checkVirusTotal = async (url) => {
  const apiKey = process.env.VIRUSTOTAL_API_KEY;
  if (!apiKey) {
    return { available: false, reason: "VIRUSTOTAL_API_KEY not configured" };
  }

  try {
    const urlId = Buffer.from(url).toString("base64").replace(/=+$/, "");
    const response = await fetch(
      `https://www.virustotal.com/api/v3/urls/${urlId}`,
      {
        method: "GET",
        headers: { "x-apikey": apiKey },
        signal: AbortSignal.timeout(10000),
      }
    );

    if (response.status === 404) {
      return {
        available: true,
        found: false,
        malicious: 0,
        suspicious: 0,
        harmless: 0,
        undetected: 0,
        totalEngines: 0,
        checkedAt: new Date().toISOString(),
      };
    }

    if (response.status === 429) {
      return { available: false, reason: "VirusTotal rate limit exceeded (429)" };
    }

    if (!response.ok) {
      return { available: false, reason: `VirusTotal API returned HTTP ${response.status}` };
    }

    const data = await response.json();
    const stats = data?.data?.attributes?.last_analysis_stats || {};

    return {
      available: true,
      found: true,
      malicious: stats.malicious || 0,
      suspicious: stats.suspicious || 0,
      harmless: stats.harmless || 0,
      undetected: stats.undetected || 0,
      totalEngines: (stats.malicious || 0) + (stats.suspicious || 0) + (stats.harmless || 0) + (stats.undetected || 0),
      reputation: data?.data?.attributes?.reputation,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return { available: false, reason: err.message };
  }
};

// ═══════════════════════════════════════════════
// 3. URLhaus API (abuse.ch — free, no key required)
// ═══════════════════════════════════════════════

const checkUrlHaus = async (url, domain) => {
  try {
    const body = new URLSearchParams({ url });
    const response = await fetch("https://urlhaus-api.abuse.ch/v1/url/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
      signal: AbortSignal.timeout(7000),
    });

    if (!response.ok) {
      return { available: false, reason: `URLhaus returned HTTP ${response.status}` };
    }

    const data = await response.json();
    if (data.query_status === "ok") {
      return {
        available: true,
        isThreat: true,
        threat: data.threat || "malware_download",
        urlStatus: data.url_status,
        tags: data.tags || [],
        reference: data.urlhaus_reference,
        checkedAt: new Date().toISOString(),
      };
    }

    // Also check host if exact URL wasn't listed
    if (domain) {
      const hostBody = new URLSearchParams({ host: domain });
      const hostResp = await fetch("https://urlhaus-api.abuse.ch/v1/host/", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: hostBody.toString(),
        signal: AbortSignal.timeout(7000),
      });
      if (hostResp.ok) {
        const hostData = await hostResp.json();
        if (hostData.query_status === "ok" && (hostData.url_count || 0) > 0) {
          return {
            available: true,
            isThreat: true,
            hostLevelMatch: true,
            urlCount: hostData.url_count,
            threat: "host_associated_with_malware",
            reference: hostData.urlhaus_reference,
            checkedAt: new Date().toISOString(),
          };
        }
      }
    }

    return {
      available: true,
      isThreat: false,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return { available: false, reason: err.message };
  }
};

// ═══════════════════════════════════════════════
// 4. OpenPhish Public Feed + Optional PhishTank
// ═══════════════════════════════════════════════

const checkOpenPhishAndPhishTank = async (url, domain) => {
  const result = { available: false, isThreat: false, source: "OpenPhish" };

  try {
    const now = Date.now();
    if (!openPhishCache.urls || now - openPhishCache.fetchedAt > OPENPHISH_TTL_MS) {
      const resp = await fetch("https://openphish.com/feed.txt", {
        method: "GET",
        signal: AbortSignal.timeout(6000),
      });
      if (resp.ok) {
        const text = await resp.text();
        const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
        const urlSet = new Set(lines.map((l) => l.toLowerCase()));
        const domSet = new Set(lines.map((l) => extractDomain(l)).filter(Boolean));
        openPhishCache = { urls: urlSet, domains: domSet, fetchedAt: now };
      }
    }

    if (openPhishCache.urls) {
      result.available = true;
      result.checkedAt = new Date().toISOString();
      const lowerUrl = url.toLowerCase();
      if (openPhishCache.urls.has(lowerUrl)) {
        result.isThreat = true;
        result.matchType = "exact_url";
      } else if (domain && openPhishCache.domains.has(domain.toLowerCase())) {
        result.isThreat = true;
        result.matchType = "domain";
      }
    } else {
      result.reason = "OpenPhish feed unavailable";
    }
  } catch (err) {
    result.reason = err.message;
  }

  // Optional PhishTank API check if configured
  const ptKey = process.env.PHISHTANK_API_KEY;
  if (ptKey) {
    try {
      const form = new URLSearchParams({
        url,
        format: "json",
        app_key: ptKey,
      });
      const ptResp = await fetch("https://checkurl.phishtank.com/checkurl/", {
        method: "POST",
        headers: {
          "Content-Type": "application/x-www-form-urlencoded",
          "User-Agent": "phishtank/scamshield",
        },
        body: form.toString(),
        signal: AbortSignal.timeout(7000),
      });
      if (ptResp.ok) {
        const ptData = await ptResp.json();
        result.phishTankChecked = true;
        if (ptData?.results?.in_database && ptData?.results?.valid) {
          result.available = true;
          result.isThreat = true;
          result.source = "PhishTank";
          result.phishId = ptData.results.phish_id;
        }
      }
    } catch {
      // Non-fatal fallback to OpenPhish result
    }
  }

  return result;
};

// ═══════════════════════════════════════════════
// 5. DNS Resolution & Email Authentication Records
// ═══════════════════════════════════════════════

const checkDnsRecords = async (domain) => {
  if (!domain || net.isIP(domain)) {
    return { available: false, reason: "DNS lookup skipped for raw IP address" };
  }

  try {
    const [aRes, aaaaRes, mxRes, txtRes, dmarcRes] = await Promise.allSettled([
      dns.resolve4(domain),
      dns.resolve6(domain),
      dns.resolveMx(domain),
      dns.resolveTxt(domain),
      dns.resolveTxt(`_dmarc.${domain}`),
    ]);

    const a = aRes.status === "fulfilled" ? aRes.value : [];
    const aaaa = aaaaRes.status === "fulfilled" ? aaaaRes.value : [];
    const mx = mxRes.status === "fulfilled" ? mxRes.value.map((m) => m.exchange) : [];
    const txt = txtRes.status === "fulfilled" ? txtRes.value.flat() : [];
    const dmarcTxt = dmarcRes.status === "fulfilled" ? dmarcRes.value.flat() : [];

    const hasSpf = txt.some((t) => t.toLowerCase().includes("v=spf1"));
    const hasDmarc = dmarcTxt.some((t) => t.toLowerCase().includes("v=dmarc1"));
    const resolves = a.length > 0 || aaaa.length > 0;

    return {
      available: true,
      resolves,
      a,
      aaaa,
      mx,
      hasMx: mx.length > 0,
      hasSpf,
      hasDmarc,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return { available: false, reason: err.message };
  }
};

// ═══════════════════════════════════════════════
// 6. SSL/TLS Certificate Validation (SSRF-Safe)
// ═══════════════════════════════════════════════

const checkSslCertificate = async (domain) => {
  if (!domain) return { available: false, reason: "No domain provided" };

  const validation = await resolveAndValidateHost(domain);
  if (!validation.safe) {
    return { available: false, reason: validation.reason };
  }

  return new Promise((resolve) => {
    let settled = false;
    const finish = (res) => {
      if (!settled) {
        settled = true;
        resolve(res);
      }
    };

    try {
      const socket = tls.connect(
        {
          host: domain,
          port: 443,
          servername: net.isIP(domain) ? undefined : domain,
          rejectUnauthorized: false,
          timeout: 6000,
        },
        () => {
          try {
            const cert = socket.getPeerCertificate();
            const authorized = socket.authorized;
            const authError = socket.authorizationError || null;
            socket.end();

            if (!cert || Object.keys(cert).length === 0) {
              return finish({ available: true, hasCertificate: false, valid: false, reason: "No SSL certificate presented" });
            }

            const validFrom = cert.valid_from ? new Date(cert.valid_from) : null;
            const validTo = cert.valid_to ? new Date(cert.valid_to) : null;
            const now = new Date();
            const daysRemaining = validTo ? Math.floor((validTo - now) / (1000 * 60 * 60 * 24)) : null;
            const isExpired = validTo ? validTo < now : false;

            finish({
              available: true,
              hasCertificate: true,
              valid: authorized && !isExpired,
              authorized,
              authorizationError: authError,
              isExpired,
              daysRemaining,
              issuer: cert.issuer?.O || cert.issuer?.CN || "Unknown",
              subject: cert.subject?.CN || domain,
              validFrom: validFrom ? validFrom.toISOString() : null,
              validTo: validTo ? validTo.toISOString() : null,
              checkedAt: new Date().toISOString(),
            });
          } catch (e) {
            socket.destroy();
            finish({ available: false, reason: e.message });
          }
        }
      );

      socket.on("timeout", () => {
        socket.destroy();
        finish({ available: false, reason: "TLS handshake timed out" });
      });

      socket.on("error", (err) => {
        finish({ available: false, reason: `TLS connection failed: ${err.code || err.message}` });
      });
    } catch (err) {
      finish({ available: false, reason: err.message });
    }
  });
};

// ═══════════════════════════════════════════════
// 7. SSRF-Safe Redirect Chain Analysis
// ═══════════════════════════════════════════════

const analyzeRedirects = async (initialUrl, maxHops = 5) => {
  const chain = [];
  let currentUrl = initialUrl;

  try {
    for (let i = 0; i < maxHops; i++) {
      const parsed = normalizeUrl(currentUrl);
      if (!parsed) {
        return { available: false, reason: "Invalid redirect URL", chain };
      }

      const hostCheck = await resolveAndValidateHost(parsed.hostname);
      if (!hostCheck.safe) {
        return { available: false, reason: hostCheck.reason, ssrfBlocked: true, chain };
      }

      const resp = await fetch(parsed.href, {
        method: "HEAD",
        redirect: "manual",
        signal: AbortSignal.timeout(5000),
      }).catch(() =>
        fetch(parsed.href, {
          method: "GET",
          redirect: "manual",
          signal: AbortSignal.timeout(5000),
        })
      );

      chain.push({ url: parsed.href, status: resp.status });

      if (resp.status >= 300 && resp.status < 400) {
        const location = resp.headers.get("location");
        if (!location) break;
        const nextParsed = new URL(location, parsed.href);
        currentUrl = nextParsed.href;
      } else {
        break;
      }
    }

    const initialDomain = extractDomain(initialUrl);
    const finalUrl = chain[chain.length - 1]?.url || initialUrl;
    const finalDomain = extractDomain(finalUrl);

    return {
      available: true,
      hops: Math.max(0, chain.length - 1),
      finalUrl,
      finalDomain,
      crossDomainRedirect: initialDomain !== finalDomain,
      chain,
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return { available: false, reason: err.message, chain };
  }
};

// ═══════════════════════════════════════════════
// 8. WHOIS / RDAP (Free Public Protocol)
// ═══════════════════════════════════════════════

const checkWhoisRdap = async (domain) => {
  if (!domain || net.isIP(domain)) {
    return { available: false, reason: "RDAP lookup skipped for raw IP" };
  }
  try {
    const response = await fetch(
      `https://rdap.org/domain/${encodeURIComponent(domain)}`,
      {
        method: "GET",
        headers: { Accept: "application/rdap+json" },
        signal: AbortSignal.timeout(8000),
      }
    );

    if (!response.ok) {
      return { available: false, reason: `RDAP returned HTTP ${response.status}` };
    }

    const data = await response.json();

    let registrationDate = null;
    let expirationDate = null;
    let lastChanged = null;

    if (Array.isArray(data.events)) {
      for (const event of data.events) {
        if (event.eventAction === "registration") registrationDate = event.eventDate;
        else if (event.eventAction === "expiration") expirationDate = event.eventDate;
        else if (event.eventAction === "last changed") lastChanged = event.eventDate;
      }
    }

    let domainAgeDays = null;
    if (registrationDate) {
      const regDate = new Date(registrationDate);
      domainAgeDays = Math.floor((Date.now() - regDate.getTime()) / (1000 * 60 * 60 * 24));
    }

    let registrar = null;
    if (Array.isArray(data.entities)) {
      for (const entity of data.entities) {
        if (entity.roles && entity.roles.includes("registrar")) {
          registrar = entity.vcardArray?.[1]?.find((v) => v[0] === "fn")?.[3] || entity.handle || null;
        }
      }
    }

    return {
      available: true,
      domainName: data.ldhName || domain,
      registrationDate,
      expirationDate,
      lastChanged,
      domainAgeDays,
      registrar,
      status: data.status || [],
      checkedAt: new Date().toISOString(),
    };
  } catch (err) {
    return { available: false, reason: err.message };
  }
};

// ═══════════════════════════════════════════════
// 9. Typosquatting & Homoglyph Detection
// ═══════════════════════════════════════════════

const levenshtein = (a, b) => {
  const m = a.length;
  const n = b.length;
  const dp = Array.from({ length: m + 1 }, () => Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
};

const normalizeHomoglyphs = (str) =>
  str
    .replace(/0/g, "o")
    .replace(/1/g, "l")
    .replace(/3/g, "e")
    .replace(/4/g, "a")
    .replace(/5/g, "s")
    .replace(/7/g, "t")
    .replace(/rn/g, "m");

const detectTyposquatting = (domain) => {
  if (!domain || net.isIP(domain)) return { suspicious: false };
  const cleanDomain = domain.toLowerCase().replace(/^www\./, "");

  // Exact match to official brand domain is safe
  for (const brand of TARGET_BRANDS) {
    if (brand.domains.some((d) => cleanDomain === d || cleanDomain.endsWith(`.${d}`))) {
      return { suspicious: false, officialBrand: brand.name };
    }
  }

  const label = cleanDomain.split(".")[0];
  const deHomoglyphed = normalizeHomoglyphs(label);

  for (const brand of TARGET_BRANDS) {
    // 1. Homoglyph / brand-in-subdomain or brand-with-suffix
    if (deHomoglyphed.includes(brand.name) && cleanDomain !== `${brand.name}.com`) {
      return {
        suspicious: true,
        targetBrand: brand.name,
        reason: `Domain "${cleanDomain}" contains or mimics brand "${brand.name}" (potential impersonation/typosquatting)`,
      };
    }

    // 2. Edit distance <= 2 for brands >= 5 chars
    if (brand.name.length >= 5) {
      const dist = levenshtein(deHomoglyphed, brand.name);
      if (dist > 0 && dist <= 2) {
        return {
          suspicious: true,
          targetBrand: brand.name,
          editDistance: dist,
          reason: `Domain "${cleanDomain}" is visually similar to "${brand.name}.com" (edit distance ${dist})`,
        };
      }
    }
  }

  return { suspicious: false };
};

// ═══════════════════════════════════════════════
// Main Intelligence Gathering Function
// ═══════════════════════════════════════════════

const gatherUrlIntelligence = async (url, options = {}) => {
  const parsed = normalizeUrl(url);
  const fullUrl = parsed ? parsed.href : url;
  const domain = extractDomain(fullUrl);
  const lastChecked = new Date().toISOString();

  const checkedSources = [];
  const unavailableChecks = [];
  const findings = [];
  let confirmedMalicious = false;
  let intelScore = 0;
  let intelMaxScore = 0;

  // Check DB cache for external APIs (GSB, VT, RDAP)
  const cached = options.skipCache ? null : await getCachedIntel(domain);
  let safeBrowsingResult, virustotalResult, whoisResult;

  const liveChecksPromise = Promise.all([
    checkUrlHaus(fullUrl, domain),
    checkOpenPhishAndPhishTank(fullUrl, domain),
    checkDnsRecords(domain),
    checkSslCertificate(domain),
    options.skipRedirects ? Promise.resolve({ available: false, reason: "Skipped" }) : analyzeRedirects(fullUrl),
  ]);

  if (cached) {
    safeBrowsingResult = cached.safe_browsing_result || { available: false, reason: "Not cached" };
    virustotalResult = cached.virustotal_result || { available: false, reason: "Not cached" };
    whoisResult = cached.whois_result || { available: false, reason: "Not cached" };
  } else {
    [safeBrowsingResult, virustotalResult, whoisResult] = await Promise.all([
      checkGoogleSafeBrowsing(fullUrl),
      checkVirusTotal(fullUrl),
      checkWhoisRdap(domain),
    ]);
    await saveCachedIntel(domain, safeBrowsingResult, virustotalResult, whoisResult);
  }

  const [urlHausResult, phishFeedResult, dnsResult, sslResult, redirectResult] = await liveChecksPromise;

  // 1. Google Safe Browsing
  if (safeBrowsingResult.available) {
    checkedSources.push({
      name: "Google Safe Browsing",
      status: safeBrowsingResult.isThreat ? "Threat Detected" : "Clean",
      checkedAt: safeBrowsingResult.checkedAt || lastChecked,
    });
    intelMaxScore += 45;
    if (safeBrowsingResult.isThreat) {
      confirmedMalicious = true;
      intelScore += 45;
      findings.push({
        source: "Google Safe Browsing",
        severity: "Critical",
        weight: 45,
        finding: `Confirmed threat match: ${safeBrowsingResult.threats.map((t) => t.type.replace(/_/g, " ").toLowerCase()).join(", ")}`,
      });
    }
  } else {
    unavailableChecks.push({ source: "Google Safe Browsing", reason: safeBrowsingResult.reason || "Unavailable" });
  }

  // 2. VirusTotal
  if (virustotalResult.available) {
    checkedSources.push({
      name: "VirusTotal",
      status: !virustotalResult.found
        ? "Not in Database"
        : virustotalResult.malicious > 0
          ? `${virustotalResult.malicious} Malicious`
          : "Clean",
      checkedAt: virustotalResult.checkedAt || lastChecked,
    });
    intelMaxScore += 35;

    if (virustotalResult.found) {
      const { malicious, suspicious, totalEngines } = virustotalResult;
      if (malicious >= 5 || (totalEngines > 0 && malicious / totalEngines > 0.15)) {
        confirmedMalicious = true;
        intelScore += 35;
        findings.push({
          source: "VirusTotal",
          severity: "Critical",
          weight: 35,
          finding: `Flagged by ${malicious}/${totalEngines} security engines as malicious (${suspicious} suspicious)`,
        });
      } else if (malicious >= 1 || suspicious >= 2) {
        intelScore += 20;
        findings.push({
          source: "VirusTotal",
          severity: "High",
          weight: 20,
          finding: `Flagged by ${malicious} malicious and ${suspicious} suspicious engine(s) out of ${totalEngines}`,
        });
      } else if (suspicious >= 1) {
        intelScore += 8;
        findings.push({
          source: "VirusTotal",
          severity: "Medium",
          weight: 8,
          finding: `Flagged as suspicious by ${suspicious}/${totalEngines} engine(s)`,
        });
      }
    }
  } else {
    unavailableChecks.push({ source: "VirusTotal", reason: virustotalResult.reason || "Unavailable" });
  }

  // 3. URLhaus (abuse.ch)
  if (urlHausResult.available) {
    checkedSources.push({
      name: "URLhaus (abuse.ch)",
      status: urlHausResult.isThreat ? "Threat Detected" : "Clean",
      checkedAt: urlHausResult.checkedAt || lastChecked,
    });
    intelMaxScore += 40;
    if (urlHausResult.isThreat) {
      confirmedMalicious = true;
      intelScore += 40;
      findings.push({
        source: "URLhaus (abuse.ch)",
        severity: "Critical",
        weight: 40,
        finding: urlHausResult.hostLevelMatch
          ? `Host associated with ${urlHausResult.urlCount} malware distribution URL(s) in URLhaus`
          : `Active malware/phishing URL listed in URLhaus (${urlHausResult.threat})`,
      });
    }
  } else {
    unavailableChecks.push({ source: "URLhaus (abuse.ch)", reason: urlHausResult.reason || "Unavailable" });
  }

  // 4. OpenPhish / PhishTank
  if (phishFeedResult.available) {
    checkedSources.push({
      name: phishFeedResult.source || "OpenPhish",
      status: phishFeedResult.isThreat ? "Phishing Match" : "Clean",
      checkedAt: phishFeedResult.checkedAt || lastChecked,
    });
    intelMaxScore += 40;
    if (phishFeedResult.isThreat) {
      confirmedMalicious = true;
      intelScore += 40;
      findings.push({
        source: phishFeedResult.source || "OpenPhish",
        severity: "Critical",
        weight: 40,
        finding: `Confirmed active phishing match (${phishFeedResult.matchType || "database"})`,
      });
    }
  } else {
    unavailableChecks.push({ source: "OpenPhish / PhishTank", reason: phishFeedResult.reason || "Unavailable" });
  }

  // 5. WHOIS / RDAP
  if (whoisResult.available) {
    checkedSources.push({
      name: "WHOIS / RDAP",
      status: whoisResult.domainAgeDays !== null ? `Age: ${whoisResult.domainAgeDays}d` : "Record Found",
      checkedAt: whoisResult.checkedAt || lastChecked,
    });
    intelMaxScore += 25;
    if (whoisResult.domainAgeDays !== null) {
      if (whoisResult.domainAgeDays < 30) {
        intelScore += 25;
        findings.push({
          source: "WHOIS / RDAP",
          severity: "High",
          weight: 25,
          finding: `Domain registered only ${whoisResult.domainAgeDays} day(s) ago — newly registered domains are high-risk`,
        });
      } else if (whoisResult.domainAgeDays < 90) {
        intelScore += 14;
        findings.push({
          source: "WHOIS / RDAP",
          severity: "Medium",
          weight: 14,
          finding: `Domain registered ${whoisResult.domainAgeDays} days ago — relatively new`,
        });
      }
    }
  } else {
    unavailableChecks.push({ source: "WHOIS / RDAP", reason: whoisResult.reason || "Unavailable" });
  }

  // 6. DNS Resolution
  if (dnsResult.available) {
    checkedSources.push({
      name: "DNS Records",
      status: dnsResult.resolves ? "Resolved" : "No A/AAAA Records",
      checkedAt: dnsResult.checkedAt || lastChecked,
    });
    intelMaxScore += 15;
    if (!dnsResult.resolves) {
      intelScore += 12;
      findings.push({
        source: "DNS Records",
        severity: "Medium",
        weight: 12,
        finding: "Domain has no active A/AAAA DNS resolution records",
      });
    }
  } else {
    unavailableChecks.push({ source: "DNS Records", reason: dnsResult.reason || "Unavailable" });
  }

  // 7. SSL/TLS Certificate
  if (sslResult.available) {
    checkedSources.push({
      name: "SSL/TLS Certificate",
      status: sslResult.valid ? `Valid (${sslResult.issuer})` : "Invalid / Untrusted",
      checkedAt: sslResult.checkedAt || lastChecked,
    });
    intelMaxScore += 20;
    if (!sslResult.hasCertificate || !sslResult.valid) {
      intelScore += 18;
      findings.push({
        source: "SSL/TLS Certificate",
        severity: "High",
        weight: 18,
        finding: sslResult.isExpired
          ? "SSL/TLS certificate has expired"
          : `SSL/TLS certificate is invalid or untrusted (${sslResult.authorizationError || sslResult.reason || "unverified"})`,
      });
    }
  } else {
    unavailableChecks.push({ source: "SSL/TLS Certificate", reason: sslResult.reason || "Unavailable" });
  }

  // 8. Redirect Analysis
  if (redirectResult.available) {
    checkedSources.push({
      name: "Redirect Inspector",
      status: redirectResult.hops > 0 ? `${redirectResult.hops} hop(s)` : "Direct",
      checkedAt: redirectResult.checkedAt || lastChecked,
    });
    intelMaxScore += 15;
    if (redirectResult.crossDomainRedirect) {
      intelScore += 14;
      findings.push({
        source: "Redirect Inspector",
        severity: "Medium",
        weight: 14,
        finding: `URL redirects across domains (${domain} → ${redirectResult.finalDomain})`,
      });
    }
  } else if (redirectResult.reason !== "Skipped") {
    unavailableChecks.push({ source: "Redirect Inspector", reason: redirectResult.reason || "Unavailable" });
  }

  // 9. Typosquatting Check (local deterministic)
  const typo = detectTyposquatting(domain);
  checkedSources.push({
    name: "Typosquatting Detector",
    status: typo.suspicious ? `Mimics ${typo.targetBrand}` : "No Brand Mimicry",
    checkedAt: lastChecked,
  });
  intelMaxScore += 25;
  if (typo.suspicious) {
    intelScore += 25;
    findings.push({
      source: "Typosquatting Detector",
      severity: "High",
      weight: 25,
      finding: typo.reason,
    });
  }

  const normalizedIntelScore = confirmedMalicious
    ? Math.max(85, Math.min(Math.round((intelScore / Math.max(intelMaxScore, 1)) * 100), 100))
    : intelMaxScore > 0
      ? Math.min(Math.round((intelScore / intelMaxScore) * 100), 100)
      : 0;

  return {
    domain,
    url: fullUrl,
    lastChecked,
    confirmedMalicious,
    sources: checkedSources.map((s) => s.name),
    checkedSources,
    unavailableChecks,
    score: normalizedIntelScore,
    maxPossibleScore: intelMaxScore,
    findings,
    rawResults: {
      safeBrowsing: safeBrowsingResult,
      virusTotal: virustotalResult,
      urlHaus: urlHausResult,
      phishFeed: phishFeedResult,
      whois: whoisResult,
      dns: dnsResult,
      ssl: sslResult,
      redirects: redirectResult,
      typosquatting: typo,
    },
  };
};

module.exports = {
  gatherUrlIntelligence,
  extractDomain,
  normalizeUrl,
  isPrivateOrReservedIp,
  resolveAndValidateHost,
  checkGoogleSafeBrowsing,
  checkVirusTotal,
  checkUrlHaus,
  checkOpenPhishAndPhishTank,
  checkDnsRecords,
  checkSslCertificate,
  analyzeRedirects,
  checkWhoisRdap,
  detectTyposquatting,
};
