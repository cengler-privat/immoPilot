import React, { useRef, useState } from 'react';
import { Loader2, Send, Sparkles, X } from 'lucide-react';
import { askKiHelper, type HelperMessage } from '../services/geminiService';
import { useImmo } from '../store/useImmoStore';

const QUICK_PROMPTS = [
  'Welche Vorgänge sind noch offen?',
  'BetrKV: Was ist umlagefähig?',
  'Anlage V & Rücklagen-Status',
  'Aktive Mieter & Kaltmieten',
];

export function KiHelperDrawer() {
  const { data, settings } = useImmo();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<HelperMessage[]>([
    {
      role: 'assistant',
      text: 'Ich kenne deinen gesamten ImmoPilot-Bestand sowie Mietrecht, BetrKV & Anlage V. Was möchtest du wissen?',
    },
  ]);
  const endRef = useRef<HTMLDivElement>(null);

  const sendQuestion = async (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || loading) return;
    const nextHistory: HelperMessage[] = [...messages, { role: 'user', text: trimmed }];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);
    try {
      const answer = await askKiHelper(trimmed, nextHistory, data, settings.geminiApiKey);
      setMessages((prev) => [...prev, { role: 'assistant', text: answer }]);
      setTimeout(() => endRef.current?.scrollIntoView({ behavior: 'smooth' }), 60);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          role: 'assistant',
          text: `Fehler bei der Anfrage: ${err instanceof Error ? err.message : 'Unbekannter Fehler'}`,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      {/* Schwebender ✦ KI-Helfer Button */}
      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="no-print fixed right-4 bottom-20 z-30 inline-flex items-center gap-2 rounded-full border border-[#FACC15]/50 bg-[#141925]/95 px-4 py-2.5 text-xs font-semibold text-[#FACC15] shadow-lg shadow-black/50 backdrop-blur transition hover:scale-[1.02] hover:bg-[#1b2233] active:scale-[0.98] md:right-6 md:bottom-6"
        >
          <Sparkles className="h-4 w-4 text-[#FACC15]" />
          <span>KI-Helfer</span>
        </button>
      )}

      {/* Chat-Drawer */}
      {open && (
        <div className="no-print fixed inset-x-3 bottom-20 z-40 flex max-h-[72vh] flex-col overflow-hidden rounded-2xl border border-[#EAB308]/40 bg-[#141925] shadow-2xl shadow-black/70 md:inset-x-auto md:right-6 md:bottom-6 md:w-[400px]">
          {/* Header */}
          <div className="flex items-center justify-between border-b border-[#262E42] bg-[#0E121B] px-4 py-3">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[#FACC15]" />
              <span className="text-xs font-semibold text-white">✦ KI-Helfer</span>
              <span className="rounded-full bg-[#EAB308]/15 px-2 py-0.5 text-[10px] text-[#FACC15]">
                Live-Daten + BetrKV
              </span>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="rounded-lg p-1 text-slate-400 hover:bg-[#262E42] hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Messages */}
          <div className="flex-1 space-y-2.5 overflow-y-auto p-3.5 text-xs">
            {messages.map((m, idx) => (
              <div
                key={idx}
                className={`max-w-[90%] whitespace-pre-wrap rounded-2xl px-3.5 py-2.5 leading-relaxed ${
                  m.role === 'user'
                    ? 'ml-auto bg-[#EAB308] font-medium text-[#090B10]'
                    : 'border border-[#262E42] bg-[#0E121B] text-slate-200'
                }`}
              >
                {m.text}
              </div>
            ))}
            {loading && (
              <div className="inline-flex items-center gap-2 rounded-2xl border border-[#262E42] bg-[#0E121B] px-3 py-2 text-slate-400">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[#FACC15]" />
                Analysiere Bestand…
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Quick Chips */}
          <div className="flex gap-1.5 overflow-x-auto border-t border-[#262E42] bg-[#0E121B]/60 px-3 py-2">
            {QUICK_PROMPTS.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => void sendQuestion(q)}
                className="shrink-0 rounded-full border border-[#262E42] bg-[#141925] px-2.5 py-1 text-[11px] text-slate-300 hover:border-[#EAB308]/60 hover:text-[#FACC15]"
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendQuestion(input);
            }}
            className="flex items-center gap-2 border-t border-[#262E42] bg-[#0E121B] p-2.5"
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Frage zu Bestand, Mietrecht, BetrKV, Anlage V…"
              className="flex-1 rounded-xl border border-[#262E42] bg-[#141925] px-3 py-2 text-xs text-white placeholder:text-slate-500 focus:border-[#EAB308] focus:outline-none"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#EAB308] text-[#090B10] transition hover:bg-[#FACC15] disabled:opacity-40"
            >
              <Send className="h-3.5 w-3.5" />
            </button>
          </form>
        </div>
      )}
    </>
  );
}
