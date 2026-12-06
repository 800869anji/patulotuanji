import { ArrowUpRight } from 'lucide-react';
import { STARTER_PROMPTS } from '../utils/chatLogic';
import { JarvisLogo } from './JarvisLogo';

interface WelcomeScreenProps {
  onSelectPrompt: (prompt: string) => void;
  disabled: boolean;
}

export function WelcomeScreen({ onSelectPrompt, disabled }: WelcomeScreenProps) {
  return (
    <section
      aria-label="Welcome to JARVIS"
      className="mx-auto my-auto flex w-full max-w-3xl flex-col items-center px-4 py-4 sm:px-6 sm:py-12"
    >
      <div className="mb-3.5 flex h-12 w-12 items-center justify-center rounded-2xl border border-sky-400/20 bg-[#0D1528] shadow-[0_0_40px_-12px_rgba(56,189,248,0.35)] sm:mb-5 sm:h-16 sm:w-16">
        <JarvisLogo size={32} active className="sm:hidden" />
        <JarvisLogo size={42} active className="hidden sm:block" />
      </div>

      <h1 className="max-w-xl text-center font-display text-xl font-semibold tracking-tight text-slate-50 [text-wrap:balance] sm:text-3xl">
        How can I help you today?
      </h1>

      <p className="mt-1.5 max-w-lg text-center text-sm leading-relaxed text-slate-400 sm:mt-2.5 sm:text-[15px]">
        Type or tap the mic to ask about learning, coding, planning, or live web information.
      </p>

      <div className="mt-5 grid w-full grid-cols-1 gap-2.5 sm:mt-10 sm:grid-cols-2 sm:gap-3">
        {STARTER_PROMPTS.map((item) => (
          <button
            key={item.id}
            type="button"
            disabled={disabled}
            onClick={() => onSelectPrompt(item.prompt)}
            className="group flex min-h-[72px] flex-col justify-between rounded-2xl border border-slate-800/90 bg-[#0D1424]/90 px-4 py-3 text-left transition-colors duration-150 hover:border-sky-400/35 hover:bg-[#111B30] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sky-400 disabled:cursor-not-allowed disabled:opacity-60 sm:min-h-[88px] sm:p-4"
          >
            <div className="flex w-full items-center justify-between gap-2">
              <span className="text-xs font-medium text-sky-400/90">{item.category}</span>
              <ArrowUpRight
                className="h-4 w-4 text-slate-500 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 group-hover:text-sky-400"
                aria-hidden="true"
              />
            </div>
            <div className="mt-1.5 sm:mt-2">
              <div className="font-display text-[14.5px] font-medium text-slate-100 sm:text-[15px]">
                {item.title}
              </div>
              <p className="mt-0.5 line-clamp-2 text-xs leading-snug text-slate-400 sm:mt-1 sm:text-[13px]">
                {item.prompt}
              </p>
            </div>
          </button>
        ))}
      </div>
    </section>
  );
}
