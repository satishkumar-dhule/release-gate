import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Captions,
  CheckCircle2,
  LayoutGrid,
  Pause,
  Play,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ABOUT_SLIDES,
  AboutSlideDefinition,
  AppWalkthroughVideo,
  SlideInteractiveCta,
  getActiveVideoChapter,
  getWalkthroughVideoForSlide,
  resolveSlideStepIndex,
} from '../engine/aboutSlidesModel';
import { InspectorDimensionTab, WorkbenchViewMode } from '../engine/workbenchModel';

export interface AboutSlidesViewProps {
  activeAppId: string;
  totalProperties?: number;
  totalChecks?: number;
  totalPops?: number;
  onNavigateCta: (cta: {
    targetView: WorkbenchViewMode;
    compareMode?: 'compare' | 'single';
    inspectorTab?: InspectorDimensionTab;
    setupTab?: 'suite' | 'envs' | 'policies';
  }) => void;
}

function speakSimpleNarration(text: string, onEnd?: () => void) {
  try {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      onEnd?.();
      return;
    }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.02;
    utterance.pitch = 1.0;
    const voices = window.speechSynthesis.getVoices();
    const preferred =
      voices.find(
        (v) =>
          v.lang.startsWith('en') &&
          (v.name.includes('Natural') ||
            v.name.includes('Google') ||
            v.name.includes('Samantha'))
      ) || voices.find((v) => v.lang.startsWith('en'));
    if (preferred) utterance.voice = preferred;
    utterance.onend = () => onEnd?.();
    utterance.onerror = () => onEnd?.();
    window.speechSynthesis.speak(utterance);
  } catch {
    onEnd?.();
  }
}

function stopNarration() {
  try {
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
  } catch {
    // Ignore
  }
}

/**
 * Clean, minimal 3-step animated visual card.
 * Shows only the current step in large, legible typography without tiny cluttered panels.
 */
const SimpleVisualWalkthrough: React.FC<{
  video: AppWalkthroughVideo;
  stepIndex: number;
}> = ({ video, stepIndex }) => {
  const activeChapter = video.chapters[stepIndex] || video.chapters[0];

  const cardsByVideo: Record<
    string,
    Array<{ step: number; badge: string; main: string; sub: string }>
  > = {
    'video-fleet-canary-pop': [
      {
        step: 0,
        badge: '01 · Pick PoP Location',
        main: 'Tokyo · Frankfurt · Ashburn',
        sub: 'Routes checks through regional Edge IP',
      },
      {
        step: 1,
        badge: '02 · Run Live Check',
        main: 'HTTP → Screenshot → Gate',
        sub: 'Streams real-time check progress',
      },
      {
        step: 2,
        badge: '03 · Release Verdict',
        main: 'GO / NO-GO Decision',
        sub: 'Backed by headers, cookies & UI',
      },
    ],
    'video-compare-visual-gate': [
      {
        step: 0,
        badge: '01 · Compare 2 Envs',
        main: 'Staging vs Production',
        sub: 'Diffs HTTP headers, cookies & layout',
      },
      {
        step: 1,
        badge: '02 · $0 Cost Gate & Accept',
        main: '< 0.1% Diff = $0 Cost',
        sub: 'Click Accept on expected UI changes',
      },
      {
        step: 2,
        badge: '03 · Wipe Slider & Heatmap',
        main: '50/50 Visual Comparison',
        sub: 'Spot layout shifts immediately',
      },
    ],
    'video-single-run-and-mcp': [
      {
        step: 0,
        badge: '01 · Single Run View',
        main: 'All Headers & Screenshot',
        sub: 'Inspect one environment without diff noise',
      },
      {
        step: 1,
        badge: '02 · Redirect Flow & curl',
        main: 'Zero-Secret curl Command',
        sub: 'Copy & reproduce any check locally',
      },
      {
        step: 2,
        badge: '03 · CI/CD & MCP API',
        main: 'REST + 20 AI Agent Tools',
        sub: 'Automate gates in GitHub Actions or Cursor',
      },
    ],
  };

  const cards = cardsByVideo[video.id] || cardsByVideo['video-fleet-canary-pop'];

  return (
    <div
      data-testid="simple-visual-stage"
      className="relative w-full aspect-[16/9] bg-[#090b10] text-slate-100 p-6 sm:p-7 flex flex-col justify-between select-none overflow-hidden"
    >
      {/* Subtle ambient glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-56 w-[420px] -translate-x-1/2 rounded-full bg-blue-500/10 blur-3xl"
      />

      {/* Top Minimal Step Header */}
      <div className="relative flex items-center justify-between border-b border-white/10 pb-3.5">
        <div className="flex items-center gap-2.5">
          <span className="inline-flex h-5.5 items-center rounded-full bg-sky-500/15 px-2.5 font-mono text-[11px] font-semibold text-sky-300 ring-1 ring-sky-400/30">
            {activeChapter.timeLabel} of 3
          </span>
          <span className="font-display text-sm font-semibold text-white">
            {activeChapter.title}
          </span>
        </div>
        <span className="font-mono text-[11px] text-slate-300">
          {video.title}
        </span>
      </div>

      {/* Center Editorial 3-Step Visual */}
      <div className="relative my-auto py-3">
        <div className="grid grid-cols-3 gap-3.5">
          {cards.map((card) => {
            const active = stepIndex === card.step;
            return (
              <motion.div
                key={card.badge}
                animate={{
                  scale: active ? 1.02 : 1,
                  opacity: active ? 1 : 0.86,
                }}
                transition={{ type: 'spring', stiffness: 360, damping: 28 }}
                className={`rounded-2xl p-4 sm:p-5 transition-colors ${
                  active
                    ? 'bg-white/[0.09] ring-1 ring-sky-400/55 text-white shadow-[0_14px_30px_-14px_rgba(56,189,248,0.4)]'
                    : 'bg-white/[0.045] ring-1 ring-white/[0.08] text-slate-200'
                }`}
              >
                <div className="font-mono text-[10px] font-semibold uppercase tracking-wider text-sky-300">
                  {card.badge}
                </div>
                <div className="font-display text-sm font-bold text-white mt-2">
                  {card.main}
                </div>
                <div className="text-xs text-slate-200 mt-1.5 leading-relaxed">
                  {card.sub}
                </div>
              </motion.div>
            );
          })}
        </div>
      </div>

      {/* Simple Progress Dots */}
      <div className="relative flex items-center justify-between text-xs text-slate-300 pt-3 border-t border-white/10">
        <span className="truncate pr-3">{activeChapter.detail}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all duration-300 ${
                i === stepIndex ? 'w-6 bg-sky-400' : 'w-1.5 bg-slate-600'
              }`}
            />
          ))}
        </div>
      </div>
    </div>
  );
};

export const AboutSlidesView: React.FC<AboutSlidesViewProps> = ({
  onNavigateCta,
}) => {
  const [activeSlideId, setActiveSlideId] = useState<string>(ABOUT_SLIDES[0].id);
  const [showAllGrid, setShowAllGrid] = useState<boolean>(false);

  // Simple 3-step visual player state
  const [isPlaying, setIsPlaying] = useState<boolean>(true);
  const [stepIndex, setStepIndex] = useState<number>(0);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(false);
  const [captionsEnabled, setCaptionsEnabled] = useState<boolean>(true);

  const lastSpokenKeyRef = useRef<string>('');

  const activeIndex = useMemo(() => {
    const idx = ABOUT_SLIDES.findIndex((s) => s.id === activeSlideId);
    return idx === -1 ? 0 : idx;
  }, [activeSlideId]);

  const currentSlide: AboutSlideDefinition =
    ABOUT_SLIDES[activeIndex] || ABOUT_SLIDES[0];

  const currentVideo: AppWalkthroughVideo = useMemo(
    () => getWalkthroughVideoForSlide(currentSlide),
    [currentSlide]
  );

  const activeChapter = useMemo(
    () =>
      currentVideo.chapters[stepIndex] ||
      getActiveVideoChapter(currentVideo, 0),
    [currentVideo, stepIndex]
  );

  // Reset step to 0 when switching slides
  useEffect(() => {
    setStepIndex(0);
  }, [currentSlide.id]);

  // Auto-advance the 3 visual steps every 4 seconds when playing
  useEffect(() => {
    if (!isPlaying || showAllGrid) return;
    const timer = setInterval(() => {
      setStepIndex((prev) => (prev + 1) % 3);
    }, 4000);
    return () => clearInterval(timer);
  }, [isPlaying, showAllGrid]);

  // Speak narration when voiceEnabled is turned on
  useEffect(() => {
    if (!voiceEnabled || showAllGrid) {
      stopNarration();
      return;
    }
    const key = `${currentSlide.id}-${stepIndex}`;
    if (lastSpokenKeyRef.current === key) return;
    lastSpokenKeyRef.current = key;
    speakSimpleNarration(activeChapter.narrationText);
  }, [voiceEnabled, showAllGrid, currentSlide.id, stepIndex, activeChapter.narrationText]);

  useEffect(() => {
    return () => stopNarration();
  }, []);

  const stepSlide = useCallback(
    (delta: -1 | 1) => {
      const nextIdx = resolveSlideStepIndex(activeIndex, ABOUT_SLIDES.length, delta);
      setActiveSlideId(ABOUT_SLIDES[nextIdx].id);
      setShowAllGrid(false);
    },
    [activeIndex]
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!showAllGrid) {
        if (e.key === 'ArrowRight') {
          e.preventDefault();
          stepSlide(1);
        } else if (e.key === 'ArrowLeft') {
          e.preventDefault();
          stepSlide(-1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showAllGrid, stepSlide]);

  const handleCtaClick = (cta: SlideInteractiveCta) => {
    stopNarration();
    onNavigateCta({
      targetView: cta.targetView,
      compareMode: cta.compareMode,
      inspectorTab: cta.inspectorTab,
      setupTab: cta.setupTab,
    });
  };

  return (
    <section
      aria-label="About Synthetic Release Gate"
      data-testid="about-slides-view"
      className="flex-1 min-h-0 flex flex-col bg-transparent text-foreground lg:overflow-hidden"
    >
      {/* Translucent Studio Guide Top Bar */}
      <header className="shrink-0 z-20 border-b border-[var(--sc-hairline)] bg-[var(--sc-surface)]/80 backdrop-blur-xl">
        <div className="mx-auto max-w-[1440px] px-5 h-11 flex items-center justify-between gap-2 overflow-x-auto">
          {/* Left: Title + 6 Simple Slide Pills */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="flex items-center gap-2">
              <BookOpen className="h-3.5 w-3.5 text-primary" />
              <h1 className="font-display text-xs font-bold text-foreground">
                5. Guide
              </h1>
            </div>

            <span className="h-3.5 w-px bg-[var(--sc-hairline)]" aria-hidden="true" />

            <nav aria-label="About slides" className="flex items-center gap-1">
              {ABOUT_SLIDES.map((slide) => {
                const active = !showAllGrid && slide.id === currentSlide.id;
                return (
                  <button
                    key={slide.id}
                    type="button"
                    onClick={() => {
                      setActiveSlideId(slide.id);
                      setShowAllGrid(false);
                    }}
                    data-testid={`slide-pill-${slide.number}`}
                    className={`relative h-7 rounded-full px-2.5 text-xs transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-foreground'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="about-slide-pill"
                        transition={{ type: 'spring', stiffness: 460, damping: 34 }}
                        className="absolute inset-0 rounded-full bg-primary shadow-[0_4px_12px_-3px_rgba(37,99,235,0.45)]"
                      />
                    )}
                    <span className="relative z-10 font-mono font-bold mr-1">{slide.number}.</span>
                    <span className="relative z-10">{slide.categoryLabel}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right: Simple Prev / Next + All 6 Overview Toggle */}
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => stepSlide(-1)}
              data-testid="slide-prev-btn"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] border border-[var(--sc-hairline)] px-2.5 text-xs font-medium text-foreground cursor-pointer transition-colors"
            >
              <ArrowLeft className="h-3 w-3" />
              <span>Prev</span>
            </button>
            <span className="font-mono text-xs text-muted-foreground px-1 tabular-nums">
              {activeIndex + 1} / {ABOUT_SLIDES.length}
            </span>
            <button
              type="button"
              onClick={() => stepSlide(1)}
              data-testid="slide-next-btn"
              className="inline-flex h-7 items-center gap-1 rounded-full bg-primary px-3 text-xs font-semibold text-primary-foreground shadow-[0_4px_12px_-3px_rgba(37,99,235,0.4)] hover:opacity-95 cursor-pointer transition-all"
            >
              <span>Next</span>
              <ArrowRight className="h-3 w-3" />
            </button>

            <span className="h-3.5 w-px bg-[var(--sc-hairline)]" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setShowAllGrid((prev) => !prev)}
              data-testid="btn-about-mode-storyboard"
              className={`inline-flex h-7 items-center gap-1 rounded-full border px-3 text-xs font-medium cursor-pointer transition-colors ${
                showAllGrid
                  ? 'border-primary bg-primary text-primary-foreground font-semibold'
                  : 'border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] text-muted-foreground hover:bg-[var(--sc-surface-hover)] hover:text-foreground'
              }`}
            >
              <LayoutGrid className="h-3 w-3" />
              <span>All 6</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area: Locked Full-Height Geometry */}
      <div className="mx-auto w-full max-w-[1440px] flex-1 min-h-0 flex flex-col p-5 sm:p-6 lg:overflow-hidden">
        {!showAllGrid ? (
          <article
            data-testid={`active-slide-${currentSlide.id}`}
            className="sc-surface-card flex-1 min-h-0 rounded-3xl overflow-hidden grid grid-cols-1 lg:grid-cols-12 items-stretch divide-y lg:divide-y-0 lg:divide-x divide-[var(--sc-hairline)]"
          >
            {/* LEFT HALF (5 Cols): Simple Title, 1-Sentence Summary, 3 Key Points & 1 Primary Action */}
            <div className="lg:col-span-5 p-7 sm:p-8 flex flex-col justify-between h-full min-h-0 overflow-y-auto">
              <div className="space-y-6">
                <div>
                  <div className="font-mono text-xs font-semibold uppercase tracking-wider text-primary">
                    Step {currentSlide.number} of 06 · {currentSlide.categoryLabel}
                  </div>
                  <h2 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-foreground mt-1.5 [text-wrap:balance]">
                    {currentSlide.title}
                  </h2>
                  <p className="mt-2.5 text-sm text-muted-foreground leading-relaxed">
                    {currentSlide.subtitle}
                  </p>
                </div>

                {/* 3 Simple Numbered Takeaways */}
                <div className="space-y-4 pt-4 border-t border-[var(--sc-hairline)]">
                  {currentSlide.highlights.map((item, idx) => (
                    <div
                      key={item.title}
                      data-testid={`slide-highlight-${idx}`}
                      className="flex items-start gap-3"
                    >
                      <span className="mt-0.5 inline-flex h-5.5 w-5.5 shrink-0 items-center justify-center rounded-full bg-[var(--sc-surface-soft)] font-mono text-xs font-bold text-primary">
                        {idx + 1}
                      </span>
                      <div>
                        <h3 className="text-sm font-semibold text-foreground">
                          {item.title}
                        </h3>
                        <p className="text-xs text-muted-foreground leading-relaxed mt-0.5">
                          {item.body}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Simple Bottom Actions */}
              <div className="pt-5 border-t border-[var(--sc-hairline)] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCtaClick(currentSlide.primaryCta)}
                    data-testid="slide-primary-cta"
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-5 text-xs font-semibold text-primary-foreground shadow-[0_6px_16px_-4px_rgba(37,99,235,0.4)] hover:opacity-95 cursor-pointer transition-all"
                  >
                    <span>{currentSlide.primaryCta.label}</span>
                  </button>
                  {currentSlide.secondaryCta && (
                    <button
                      type="button"
                      onClick={() => handleCtaClick(currentSlide.secondaryCta!)}
                      data-testid="slide-secondary-cta"
                      className="inline-flex h-9 items-center gap-1.5 rounded-full bg-[var(--sc-surface-soft)] hover:bg-[var(--sc-surface-hover)] border border-[var(--sc-hairline)] px-4 text-xs font-medium text-foreground cursor-pointer transition-colors"
                    >
                      <span>{currentSlide.secondaryCta.label}</span>
                    </button>
                  )}
                </div>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  Slide {activeIndex + 1} / {ABOUT_SLIDES.length}
                </span>
              </div>
            </div>

            {/* RIGHT HALF (7 Cols): Clean Visual Walkthrough with Locked-Height Closed Captions */}
            <div className="lg:col-span-7 p-6 sm:p-7 bg-[var(--sc-surface-soft)]/35 flex flex-col justify-between h-full min-h-0 gap-4">
              {/* Simple 3-Button Media Header */}
              <div className="shrink-0 flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">
                  Visual Walkthrough: {currentVideo.title}
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    data-testid="studio-player-play-toggle"
                    className="inline-flex h-7.5 items-center gap-1.5 rounded-full bg-[var(--sc-surface)] hover:bg-[var(--sc-surface-hover)] border border-[var(--sc-hairline)] px-3 text-xs font-medium text-foreground cursor-pointer transition-colors"
                  >
                    {isPlaying ? (
                      <>
                        <Pause className="h-3 w-3" />
                        <span>Pause</span>
                      </>
                    ) : (
                      <>
                        <Play className="h-3 w-3" />
                        <span>Play</span>
                      </>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      const next = !voiceEnabled;
                      setVoiceEnabled(next);
                      if (next) {
                        lastSpokenKeyRef.current = `${currentSlide.id}-manual-${Date.now()}`;
                        speakSimpleNarration(activeChapter.narrationText);
                      } else {
                        stopNarration();
                      }
                    }}
                    data-testid="studio-player-voice-toggle"
                    className={`inline-flex h-7.5 items-center gap-1.5 rounded-full border px-3 text-xs font-medium cursor-pointer transition-colors ${
                      voiceEnabled
                        ? 'border-primary bg-primary text-primary-foreground font-semibold'
                        : 'border-[var(--sc-hairline)] bg-[var(--sc-surface)] text-foreground hover:bg-[var(--sc-surface-hover)]'
                    }`}
                  >
                    {voiceEnabled ? (
                      <Volume2 className="h-3.5 w-3.5" />
                    ) : (
                      <VolumeX className="h-3.5 w-3.5 text-muted-foreground" />
                    )}
                    <span>{voiceEnabled ? 'Voice ON' : 'Voice'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setCaptionsEnabled((c) => !c)}
                    data-testid="studio-player-cc-toggle"
                    className={`inline-flex h-7.5 items-center gap-1.5 rounded-full border px-2.5 text-xs font-medium cursor-pointer transition-colors ${
                      captionsEnabled
                        ? 'border-primary/40 bg-primary/10 text-primary font-semibold'
                        : 'border-[var(--sc-hairline)] bg-[var(--sc-surface)] text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Captions className="h-3.5 w-3.5" />
                    <span>CC</span>
                  </button>
                </div>
              </div>

              {/* Clean Visual Card + Fixed-Height Closed Caption Bar (0px jump when toggling CC) */}
              <div className="flex-1 min-h-0 flex flex-col justify-between rounded-2xl overflow-hidden bg-[#090b10] ring-1 ring-white/10 shadow-[0_18px_40px_-16px_rgba(0,0,0,0.45)]">
                <div className="flex-1 min-h-0 flex flex-col justify-center">
                  <SimpleVisualWalkthrough
                    video={currentVideo}
                    stepIndex={stepIndex}
                  />
                </div>

                <div
                  data-testid="studio-closed-caption-bar"
                  className="shrink-0 min-h-[44px] border-t border-white/10 bg-[#0d111a] px-5 py-2.5 text-xs text-slate-100 flex items-center gap-2.5"
                >
                  <span
                    className={`shrink-0 rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                      captionsEnabled
                        ? 'bg-sky-500/15 text-sky-300 ring-1 ring-sky-400/30'
                        : 'bg-slate-800 text-slate-400'
                    }`}
                  >
                    CC
                  </span>
                  <p className="leading-snug truncate">
                    {captionsEnabled
                      ? `“${activeChapter.narrationText}”`
                      : 'Captions hidden — click CC above to show'}
                  </p>
                </div>
              </div>

              {/* 3 Simple Clickable Step Buttons */}
              <div className="shrink-0 grid grid-cols-3 gap-2.5">
                {currentVideo.chapters.map((chap, idx) => {
                  const active = idx === stepIndex;
                  return (
                    <button
                      key={chap.timeLabel}
                      type="button"
                      onClick={() => {
                        setStepIndex(idx);
                        if (voiceEnabled) {
                          lastSpokenKeyRef.current = `${currentSlide.id}-click-${idx}-${Date.now()}`;
                          speakSimpleNarration(chap.narrationText);
                        }
                      }}
                      data-testid={`deck-video-chapter-${idx}`}
                      className={`rounded-2xl p-3 text-left transition-all cursor-pointer ${
                        active
                          ? 'bg-primary/[0.08] ring-1 ring-primary/45 font-semibold'
                          : 'bg-[var(--sc-surface)] ring-1 ring-[var(--sc-hairline)] text-muted-foreground hover:text-foreground hover:bg-[var(--sc-surface-hover)]'
                      }`}
                    >
                      <div
                        className={`font-mono text-[10px] uppercase ${
                          active ? 'text-primary font-bold' : 'text-muted-foreground'
                        }`}
                      >
                        {chap.timeLabel}
                      </div>
                      <div className="text-xs font-semibold text-foreground mt-0.5 truncate">
                        {chap.title}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </article>
        ) : (
          /* Locked Full-Height All-6 Overview Grid */
          <div
            data-testid="about-storyboard-grid"
            className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5 items-stretch"
          >
            {ABOUT_SLIDES.map((slide) => (
              <div
                key={slide.id}
                data-testid={`storyboard-card-${slide.number}`}
                onClick={() => {
                  setActiveSlideId(slide.id);
                  setShowAllGrid(false);
                }}
                className="sc-surface-card rounded-3xl p-6 flex flex-col justify-between h-full hover:ring-1 hover:ring-primary/40 transition-all cursor-pointer"
              >
                <div className="space-y-2.5">
                  <div className="font-mono text-xs font-semibold text-primary">
                    {slide.number} · {slide.categoryLabel}
                  </div>
                  <h2 className="font-display text-lg font-bold text-foreground">
                    {slide.title}
                  </h2>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {slide.subtitle}
                  </p>
                </div>

                <div className="pt-3 border-t border-[var(--sc-hairline)] flex items-center justify-between text-xs font-semibold text-foreground">
                  <span>Open Step {slide.number}</span>
                  <ArrowRight className="h-3.5 w-3.5 text-primary" />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
