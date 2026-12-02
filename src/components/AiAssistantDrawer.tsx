import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Send, Trash2, X } from 'lucide-react';
import type { ChatMessage, CompleteWeatherBundle, UnitSystem } from '../types/weather';
import { buildWeatherContextDigest } from '../utils/weatherMath';
import { fetchJsonSafe } from '../utils/safeJson';

interface AiAssistantDrawerProps {
  open: boolean;
  onClose: () => void;
  bundle: CompleteWeatherBundle | null;
  unit: UnitSystem;
  pendingPrompt: string | null;
  onClearPendingPrompt: () => void;
}

const SUGGESTED_PROMPTS = [
  "Quels sont les records absolus (chaleur, froid, pluie, rafales, neige) et l'évolution climatique depuis 1940 / 1850 ?",
  "Quel est le bilan météo mondial actuel (ouragans, vagues de chaleur, tempêtes, inondations et records de température) ?",
  "Analyse le risque de pluie et rafales sur les 3 prochaines heures (pas de 15 min) et le meilleur créneau aujourd'hui.",
  'Que révèle le sondage vertical (1000 → 200 hPa), le Jet Stream et les indices orageux CAPE ?',
  'Les 6 modèles NWP + MET Norway et le cône Ensemble P10–P90 sont-ils fiables cette semaine ?',
  "Fais-moi un bilan complet qualité de l'air CAMS, 6 pollens et indice UV.",
];

function renderFormattedText(text: string) {
  const lines = text.split('\n');
  return lines.map((line, idx) => {
    const trimmed = line.trim();
    if (!trimmed) return <div key={idx} className="h-2" />;

    const formatInline = (str: string) => {
      const parts = str.split(/(\*\*[^*]+\*\*)/g);
      return parts.map((part, pIdx) => {
        if (part.startsWith('**') && part.endsWith('**')) {
          return (
            <strong key={pIdx} className="font-semibold text-slate-900 dark:text-white">
              {part.slice(2, -2)}
            </strong>
          );
        }
        return <span key={pIdx}>{part}</span>;
      });
    };

    if (trimmed.startsWith('### ') || trimmed.startsWith('## ')) {
      return (
        <h4 key={idx} className="font-semibold text-slate-900 dark:text-white mt-2 mb-1">
          {formatInline(trimmed.replace(/^#{2,3}\s+/, ''))}
        </h4>
      );
    }

    if (trimmed.startsWith('- ') || trimmed.startsWith('* ')) {
      return (
        <div key={idx} className="flex items-start gap-2 pl-1">
          <span aria-hidden="true" className="text-sky-600 dark:text-sky-400 mt-0.5">•</span>
          <span>{formatInline(trimmed.slice(2))}</span>
        </div>
      );
    }

    return <p key={idx}>{formatInline(trimmed)}</p>;
  });
}

export function AiAssistantDrawer({
  open,
  onClose,
  bundle,
  unit,
  pendingPrompt,
  onClearPendingPrompt,
}: AiAssistantDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  const sendMessage = async (textToSend: string) => {
    const clean = textToSend.trim();
    if (!clean || loading) return;

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: clean,
      timestamp: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
    };

    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setLoading(true);

    try {
      const weatherContext = bundle ? buildWeatherContextDigest(bundle, unit) : '';
      const data = await fetchJsonSafe<{
        reply?: string;
        fetchedCities?: string[];
        error?: string;
      }>('/api/ai/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          message: clean,
          history: messages.map((m) => ({ role: m.role, content: m.content })),
          weatherContext,
          unitSystem: unit,
        }),
        fallbackError: "Impossible de joindre l'assistant météorologue pour le moment.",
        retries: 0,
      });

      if (data.error) {
        throw new Error(data.error);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: data.reply || 'Aucune réponse générée.',
          timestamp: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
          fetchedCities: data.fetchedCities,
        },
      ]);
    } catch (err) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          content:
            err instanceof Error
              ? err.message
              : "Impossible de joindre l'assistant météorologue pour le moment.",
          timestamp: new Date().toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }),
          error: true,
        },
      ]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open && pendingPrompt) {
      const p = pendingPrompt;
      onClearPendingPrompt();
      void sendMessage(p);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, pendingPrompt]);

  if (!open) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-stretch justify-end bg-slate-950/55"
      role="dialog"
      aria-modal="true"
      aria-label="Assistant météorologue IA"
      data-testid="ai-assistant-drawer"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="w-full sm:max-w-lg bg-white dark:bg-[#111827] h-[88dvh] sm:h-full rounded-t-3xl sm:rounded-none border-t sm:border-t-0 sm:border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden animate-sheet-up sm:animate-none">
        {/* Mobile Drag Handle */}
        <div
          aria-hidden="true"
          className="sm:hidden w-10 h-1 rounded-full bg-slate-300 dark:bg-slate-700 mx-auto mt-2.5 shrink-0"
        />

        {/* Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2 className="text-base font-bold text-slate-900 dark:text-white truncate">
              Assistant Météorologue IA
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              {bundle
                ? `${bundle.location.name} · ${bundle.activeSources.length} sources fusionnées + recherche mondiale`
                : 'Sélectionnez un lieu ou posez une question sur n’importe quelle ville'}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => setMessages([])}
                aria-label="Effacer la conversation"
                className="w-10 h-10 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white cursor-pointer"
              >
                <Trash2 className="w-4 h-4 sm:w-3.5 sm:h-3.5" aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Fermer l'assistant IA"
              className="w-10 h-10 sm:w-8 sm:h-8 inline-flex items-center justify-center rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Messages Area */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-4 py-2">
              <div className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                L'assistant connaît l'ensemble des flux actifs : prévisions 15 min, sondage vertical 1000→200 hPa, 6 modèles NWP + MET Norway, Ensemble 51 membres (P10–P90), air CAMS, pollens, sols, marine, hydrologie GloFAS, météo spatiale NOAA ainsi que l'analyse mondiale temps réel (NASA EONET, GDACS ONU, NOAA NHC).
              </div>
              <div className="space-y-2">
                <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                  Questions suggérées
                </p>
                {SUGGESTED_PROMPTS.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    onClick={() => void sendMessage(prompt)}
                    className="w-full text-left px-3.5 py-2.5 text-xs text-slate-700 dark:text-slate-200 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg hover:border-sky-500 transition-colors cursor-pointer"
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => (
              <div
                key={msg.id}
                className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
              >
                <div
                  className={`max-w-[92%] rounded-xl px-4 py-3 text-sm leading-relaxed space-y-1.5 ${
                    msg.role === 'user'
                      ? 'bg-sky-600 text-white'
                      : msg.error
                        ? 'bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-200'
                        : 'bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  {msg.role === 'user' ? (
                    <p>{msg.content}</p>
                  ) : (
                    renderFormattedText(msg.content)
                  )}
                  {msg.fetchedCities && msg.fetchedCities.length > 0 && (
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2 border-t border-slate-200/70 dark:border-slate-800">
                      Données temps réel consultées : {msg.fetchedCities.join(' · ')}
                    </p>
                  )}
                  {msg.error && (
                    <button
                      type="button"
                      onClick={() => {
                        const lastUser = [...messages].reverse().find((m) => m.role === 'user');
                        if (lastUser) void sendMessage(lastUser.content);
                      }}
                      className="mt-2 inline-block text-xs font-medium underline text-rose-700 dark:text-rose-300 hover:opacity-80 cursor-pointer"
                    >
                      Réessayer cette question
                    </button>
                  )}
                </div>
                <span className="text-[11px] font-mono tabular-nums text-slate-400 mt-1 px-1">
                  {msg.timestamp}
                </span>
              </div>
            ))
          )}

          {loading && (
            <div className="flex items-start">
              <div className="bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                Analyse des données météorologiques multi-sources en cours...
              </div>
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Input Form */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendMessage(input);
          }}
          className="p-3.5 sm:p-4 pb-safe border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] shrink-0"
        >
          <div className="flex items-center gap-2">
            <label htmlFor="ai-chat-input" className="sr-only">
              Votre question météorologique
            </label>
            <input
              id="ai-chat-input"
              type="text"
              maxLength={800}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={loading}
              placeholder="Posez une question météo, sondage, comparatif..."
              className="flex-1 min-w-0 h-11 sm:h-10 px-3.5 text-base sm:text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-sky-600"
            />
            <button
              type="submit"
              disabled={loading || !input.trim()}
              aria-label="Envoyer la question"
              className="h-11 sm:h-10 px-4 rounded-lg bg-sky-600 text-white hover:bg-sky-700 disabled:opacity-40 inline-flex items-center justify-center gap-1.5 text-sm font-medium cursor-pointer shrink-0"
            >
              <Send className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </form>
      </aside>
    </div>,
    document.body
  );
}
