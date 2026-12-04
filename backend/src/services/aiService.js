/**
 * ScamShield AI Service V3
 * Gemini AI integration for structured text analysis and grounded natural-language explanations.
 *
 * Rules:
 * - Deterministic detection & external threat intel always run independently.
 * - AI must never invent threat intelligence findings or override a confirmed external malicious URL match.
 * - Graceful fallback when GEMINI_API_KEY is not configured or API fails.
 */

const { GoogleGenerativeAI } = require("@google/generative-ai");

const getGenAI = () => {
  const key = process.env.GEMINI_API_KEY;
  if (!key || key === "your_gemini_api_key_here") return null;
  return new GoogleGenerativeAI(key);
};

// ═══════════════════════════════════════════════
// AI Deep Analysis (During Detection)
// ═══════════════════════════════════════════════

const analyzeWithAI = async (text, scanType) => {
  const genAI = getGenAI();
  if (!genAI) {
    return { available: false, reason: "GEMINI_API_KEY not configured" };
  }

  try {
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

    const typePrompts = {
      job: `Analyze this job posting for scam indicators (unrealistic salary, upfront fees, data theft, informal messaging, MLM, vague company info).`,
      message: `Analyze this message for phishing/social engineering indicators (urgency, fear threats, fake prizes, credential/OTP harvesting, payment demands, brand impersonation).`,
      payment: `Analyze this payment request for advance-fee fraud (registration/training/ID fees, gift cards, crypto, personal accounts, fake refund guarantees).`,
      recruiter: `Analyze this recruiter profile for impersonation or fraud (free/disposable email, domain mismatch, informal messaging exclusivity).`,
      url: `Analyze this URL for structural phishing/brand impersonation/typosquatting indicators. Do NOT claim external blacklist status unless evident from the URL itself.`,
    };

    const prompt = `You are a cybersecurity fraud analyst. ${typePrompts[scanType] || typePrompts.message}

INPUT TEXT:
"""
${String(text || "").substring(0, 3000)}
"""

Respond ONLY with valid JSON in this exact format (no markdown, no code blocks):
{
  "riskAssessment": "LOW" | "MODERATE" | "HIGH" | "CRITICAL",
  "riskScore": <number 0-100>,
  "indicators": [
    {
      "category": "<risk category>",
      "finding": "<specific finding grounded in input text>",
      "severity": "Low" | "Medium" | "High" | "Critical"
    }
  ],
  "summary": "<1-2 sentence grounded summary>"
}

RULES:
- Only report indicators actually observed in the input text.
- Never invent DNS, WHOIS, VirusTotal, or Safe Browsing results.
- Category must be one of: "Payment Risk", "Content Risk", "Behavior Risk", "Communication Risk", "URL Risk", "Identity Risk", "Data Theft Risk", "Social Engineering", "Company Risk".`;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    let responseText = response.text().trim();
    responseText = responseText.replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/i, "").trim();

    const parsed = JSON.parse(responseText);
    if (!parsed.riskAssessment || typeof parsed.riskScore !== "number" || !Array.isArray(parsed.indicators)) {
      return { available: false, reason: "Invalid AI response structure" };
    }

    parsed.riskScore = Math.max(0, Math.min(100, Math.round(parsed.riskScore)));

    return {
      available: true,
      riskAssessment: parsed.riskAssessment,
      riskScore: parsed.riskScore,
      indicators: parsed.indicators.slice(0, 8),
      summary: parsed.summary || "",
    };
  } catch (error) {
    console.error("AI Analysis Error:", error.message);
    return { available: false, reason: error.message };
  }
};

// ═══════════════════════════════════════════════
// Grounded Post-Hoc Explanation Generator
// ═══════════════════════════════════════════════

const generateExplanation = async (scanContext, riskResult) => {
  const reasons = riskResult.reasons || [];
  const score = riskResult.score ?? 0;
  const riskLevel = riskResult.riskLevel || "Low Risk";
  const scanType = scanContext.scanType || "scan";

  const fallbackExplanation = () => {
    if (reasons.length === 0) {
      return `This ${scanType} scan scored ${score}/100 (${riskLevel}) with no specific red flags detected in the provided input. Always verify the organization and contact details independently before sharing personal information.`;
    }
    return `This ${scanType} scan was rated ${riskLevel} (${score}/100) based on ${reasons.length} detected indicator(s): ${reasons.slice(0, 4).join("; ")}.`;
  };

  const genAI = getGenAI();
  if (!genAI) {
    return fallbackExplanation();
  }

  try {
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });
    const intelNote = riskResult.confirmedMalicious
      ? "CRITICAL: External threat intelligence confirmed this URL/domain as malicious. Do NOT downplay or contradict this."
      : "";

    const prompt = `You are a cybersecurity analyst explaining a ${scanType} scan result to a non-technical user in 2-3 clear sentences.

Final Score: ${score}/100 (${riskLevel})
Input Summary: ${String(scanContext.summary || "").substring(0, 800)}
Detected Evidence: ${reasons.length > 0 ? reasons.join(" | ") : "None"}
${intelNote}

Rules:
- Ground your explanation strictly in the Detected Evidence above.
- Do not invent any external checks or facts not listed.
- Do NOT use markdown formatting (no asterisks, no bullet points). Plain text only.`;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    const text = response.text().trim();
    return text || fallbackExplanation();
  } catch (error) {
    console.error("AI Explanation Error:", error.message);
    return fallbackExplanation();
  }
};

// ═══════════════════════════════════════════════
// Security Assistant Chat
// ═══════════════════════════════════════════════

const chatResponse = async (userMessage) => {
  const genAI = getGenAI();
  if (!genAI) {
    return "ScamShield AI Assistant is currently running in offline guidance mode because GEMINI_API_KEY is not configured. General safety tip: legitimate employers never ask for upfront registration fees, security deposits, or OTPs. Use the Scan page to run deterministic and threat-intelligence checks on any job, message, payment, recruiter, or URL.";
  }

  try {
    const model = genAI.getGenerativeModel({ model: "gemini-2.5-flash" });

    const prompt = `You are ScamShield Security Assistant, helping users evaluate potential job scams, phishing messages, advance-fee payment requests, fake recruiters, and suspicious URLs.

RULES:
- Keep responses concise (max 3-4 short paragraphs).
- Be clear, practical, and objective.
- Never claim a URL or company is safe or malicious from memory — advise running it through the ScamShield Scanner.
- Do NOT use markdown formatting — plain text only.

User Message: ${String(userMessage || "").substring(0, 2000)}

Respond helpfully:`;

    const result = await model.generateContent(prompt);
    const response = await result.response;
    return response.text();
  } catch (error) {
    console.error("Chat AI Error:", error.message);
    return "I'm having trouble reaching the AI service right now. In the meantime, remember: never pay upfront fees for a job, never share OTPs or banking credentials, and verify recruiter emails against official company domains.";
  }
};

module.exports = { analyzeWithAI, generateExplanation, chatResponse };
