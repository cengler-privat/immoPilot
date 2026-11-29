import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';

interface SpeechInputButtonProps {
  onTranscript: (text: string) => void;
  disabled?: boolean;
}

interface SpeechRecognitionEventLike {
  results: {
    length: number;
    [index: number]: {
      isFinal: boolean;
      [altIndex: number]: { transcript: string };
    };
  };
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecognitionEventLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function getSpeechConstructor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: new () => SpeechRecognitionLike;
    webkitSpeechRecognition?: new () => SpeechRecognitionLike;
  };
  return w.SpeechRecognition || w.webkitSpeechRecognition || null;
}

/**
 * Kompaktes Mikrofon-Icon (Web Speech API, de-DE).
 * Pulsiert während der Aufnahme golden und blendet sich sauber aus,
 * falls der Browser keine Web Speech API unterstützt.
 */
export function SpeechInputButton({ onTranscript, disabled = false }: SpeechInputButtonProps) {
  const [supported] = useState<boolean>(() => Boolean(getSpeechConstructor()));
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    return () => {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
    };
  }, []);

  if (!supported) return null;

  const toggle = () => {
    if (listening) {
      try {
        recRef.current?.stop();
      } catch {
        // ignore
      }
      setListening(false);
      return;
    }

    const Ctor = getSpeechConstructor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = 'de-DE';
    rec.continuous = false;
    rec.interimResults = true;

    rec.onresult = (ev) => {
      let combined = '';
      for (let i = 0; i < ev.results.length; i++) {
        combined += ev.results[i][0]?.transcript || '';
      }
      if (combined.trim()) {
        onTranscript(combined.trim());
      }
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);

    recRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  };

  return (
    <button
      type="button"
      disabled={disabled}
      onClick={toggle}
      title={listening ? 'Aufnahme stoppen' : 'Spracheingabe (de-DE)'}
      className={`inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border transition ${
        listening
          ? 'animate-pulse border-[#FACC15] bg-[#EAB308]/25 text-[#FACC15] shadow-md shadow-[#EAB308]/20'
          : 'border-[#262E42] bg-[#0E121B] text-slate-300 hover:border-[#EAB308]/60 hover:text-[#FACC15]'
      }`}
    >
      {listening ? <MicOff className="h-4 w-4" /> : <Mic className="h-4 w-4" />}
    </button>
  );
}
