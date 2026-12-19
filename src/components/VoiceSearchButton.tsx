import { useRef, useState } from 'react';
import { Mic, MicOff } from 'lucide-react';
import { useVoice } from '../contexts/VoiceContext';
import {
  getSpeechRecognitionCtor,
  isGlobalSmartVoiceQuery,
  type SpeechRecognitionLike,
} from '../lib/voiceAssistant';

interface VoiceSearchButtonProps {
  onTranscript: (text: string) => void;
  /** Position inside a relative wrapper (left side for RTL inputs) */
  inline?: boolean;
  size?: 'sm' | 'md';
  title?: string;
  /** If true, any navigation/result command spoken inside this search bar routes through AI + floating cloud */
  allowSmartRoute?: boolean;
}

export function VoiceSearchButton({
  onTranscript,
  inline = true,
  size = 'sm',
  title = 'بحث أو أمر بالصوت (Vocale)',
  allowSmartRoute = true,
}: VoiceSearchButtonProps) {
  const { voiceLang, runSmartVoiceCommand } = useVoice();
  const [listening, setListening] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  const toggle = () => {
    if (listening) {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
      setListening(false);
      return;
    }

    const Ctor = getSpeechRecognitionCtor();
    if (!Ctor) {
      void runSmartVoiceCommand('مساعدة الميكروفون غير مدعوم');
      return;
    }

    const recognition = new Ctor();
    recognition.lang = voiceLang;
    recognition.continuous = false;
    recognition.interimResults = false;
    recognition.maxAlternatives = 1;

    recognition.onresult = (ev) => {
      let captured = '';
      for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
        const txt = ev.results[i]?.[0]?.transcript || '';
        captured += ` ${txt}`;
      }
      const cleaned = captured.trim();
      if (!cleaned) return;

      if (allowSmartRoute && isGlobalSmartVoiceQuery(cleaned)) {
        void runSmartVoiceCommand(cleaned);
      } else {
        onTranscript(cleaned);
      }
    };

    recognition.onerror = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    recognition.onend = () => {
      setListening(false);
      recognitionRef.current = null;
    };

    try {
      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      recognitionRef.current = null;
    }
  };

  const iconCls = size === 'md' ? 'w-4 h-4' : 'w-3.5 h-3.5';
  const posCls = inline ? 'absolute left-1.5 top-1/2 -translate-y-1/2' : '';

  return (
    <button
      type="button"
      onClick={toggle}
      title={listening ? 'جاري الاستماع... اضغط للإيقاف' : title}
      aria-label={listening ? 'إيقاف البحث الصوتي' : title}
      className={`${posCls} inline-flex items-center justify-center rounded-lg p-1.5 transition-colors ${
        listening
          ? 'bg-rose-600 text-white animate-pulse'
          : 'text-teal-700 hover:bg-teal-100/90 hover:text-teal-950'
      }`}
    >
      {listening ? <MicOff className={iconCls} /> : <Mic className={iconCls} />}
    </button>
  );
}
