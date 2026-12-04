import { useState, useRef, useEffect } from "react";
import { Bot, Send, User } from "lucide-react";
import toast from "react-hot-toast";

import Navbar from "../components/Navbar";
import { sendChatMessage } from "../services/chatService";

const SUGGESTED_PROMPTS = [
  "A recruiter is asking for a $50 refundable laptop deposit before onboarding. Is this safe?",
  "How do I verify if a recruiter email domain actually belongs to the company?",
  "Someone sent me an urgent WhatsApp message saying my bank account is suspended with a link.",
];

export default function SecurityAssistant() {
  const [messages, setMessages] = useState([
    {
      role: "assistant",
      text: "Hello. I am the ScamShield Security Assistant. Ask me about suspicious job offers, recruiter messages, payment demands, or phishing links. For deep URL/domain checks, use the Scan or Company Verification pages.",
    },
  ]);
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = async (textOverride) => {
    const content = (textOverride ?? input).trim();
    if (!content || loading) return;

    setInput("");
    setMessages((prev) => [...prev, { role: "user", text: content }]);
    setLoading(true);

    try {
      const res = await sendChatMessage(content);
      setMessages((prev) => [...prev, { role: "assistant", text: res.reply }]);
    } catch (error) {
      toast.error(error.response?.data?.message || "Failed to reach Security Assistant");
      setMessages((prev) => [
        ...prev,
        {
          role: "assistant",
          text: "Unable to process your request right now. Please try again or use the deterministic Scanner.",
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0A0F18] text-slate-100 flex flex-col">
      <Navbar />

      <main className="flex-1 max-w-4xl w-full mx-auto px-4 sm:px-6 py-8 flex flex-col gap-4">
        <div className="border-b border-slate-800 pb-4">
          <h1 className="text-2xl font-semibold text-slate-100">Security Assistant</h1>
          <p className="text-sm text-slate-400 mt-0.5">
            AI-powered guidance for evaluating suspicious communications and fraud tactics.
          </p>
        </div>

        {/* Suggested Prompts */}
        <div className="flex flex-wrap gap-2">
          {SUGGESTED_PROMPTS.map((p, i) => (
            <button
              key={i}
              type="button"
              onClick={() => handleSend(p)}
              className="text-left text-xs px-3 py-1.5 rounded-md border border-slate-800 bg-[#0F172A] hover:border-slate-700 text-slate-300 cursor-pointer"
            >
              {p}
            </button>
          ))}
        </div>

        {/* Messages */}
        <div className="flex-1 min-h-[380px] max-h-[560px] overflow-y-auto rounded-lg border border-slate-800 bg-[#0F172A] p-4 space-y-4">
          {messages.map((m, idx) => (
            <div
              key={idx}
              className={`flex items-start gap-3 ${m.role === "user" ? "justify-end" : ""}`}
            >
              {m.role === "assistant" && (
                <div className="w-7 h-7 rounded-md bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center flex-shrink-0">
                  <Bot className="w-4 h-4 text-emerald-400" />
                </div>
              )}
              <div
                className={`max-w-[80%] rounded-lg px-4 py-2.5 text-sm leading-relaxed whitespace-pre-wrap ${
                  m.role === "user"
                    ? "bg-emerald-600 text-white"
                    : "bg-[#0B111E] border border-slate-800 text-slate-200"
                }`}
              >
                {m.text}
              </div>
              {m.role === "user" && (
                <div className="w-7 h-7 rounded-md bg-slate-800 flex items-center justify-center flex-shrink-0">
                  <User className="w-4 h-4 text-slate-300" />
                </div>
              )}
            </div>
          ))}
          {loading && (
            <div className="text-xs text-slate-400">Analyzing your question...</div>
          )}
          <div ref={bottomRef} />
        </div>

        {/* Input */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex gap-2"
        >
          <input
            type="text"
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Describe a suspicious message, offer, or payment request..."
            className="flex-1 px-4 py-2.5 rounded-md bg-[#0F172A] border border-slate-800 text-sm text-slate-100 focus:border-emerald-500 outline-none"
          />
          <button
            type="submit"
            disabled={loading || !input.trim()}
            className="px-4 py-2.5 rounded-md bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-medium text-white flex items-center gap-1.5 cursor-pointer"
          >
            <Send className="w-3.5 h-3.5" />
            Send
          </button>
        </form>
      </main>
    </div>
  );
}
