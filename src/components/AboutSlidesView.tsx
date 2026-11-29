import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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

  return (
    <div
      data-testid="simple-visual-stage"
      className="relative w-full aspect-[16/9] bg-zinc-950 text-zinc-100 p-6 flex flex-col justify-between select-none"
    >
      {/* Top Minimal Step Header */}
      <div className="flex items-center justify-between border-b border-zinc-800 pb-3">
        <div className="flex items-center gap-2">
          <span className="inline-flex h-5 items-center rounded bg-emerald-500/20 border border-emerald-500/40 px-2 font-mono text-[11px] font-semibold text-emerald-300">
            {activeChapter.timeLabel} of 3
          </span>
          <span className="text-sm font-semibold text-white">
            {activeChapter.title}
          </span>
        </div>
        <span className="font-mono text-xs text-zinc-400">
          {video.title}
        </span>
      </div>

      {/* Center Clean Visual Diagram (1 simple visual per tour) */}
      <div className="my-auto py-2">
        {video.id === 'video-fleet-canary-pop' && (
          <div className="grid grid-cols-3 gap-3">
            {[
              {
                step: 0,
                badge: '1. Pick PoP Location',
                main: 'Tokyo · Frankfurt · Ashburn',
                sub: 'Routes checks through regional Edge IP',
              },
              {
                step: 1,
                badge: '2. Run Live Check',
                main: 'HTTP → Screenshot → Gate',
                sub: 'Streams real-time check progress',
              },
              {
                step: 2,
                badge: '3. Release Verdict',
                main: '✓ GO / NO-GO Decision',
                sub: 'Backed by headers, cookies & UI',
              },
            ].map((card) => {
              const active = stepIndex === card.step;
              return (
                <div
                  key={card.badge}
                  className={`rounded-md border p-4 transition-all ${
                    active
                      ? 'border-emerald-400 bg-emerald-500/15 text-white scale-[1.02]'
                      : 'border-zinc-800 bg-zinc-900/70 text-zinc-400'
                  }`}
                >
                  <div className="font-mono text-[11px] uppercase tracking-wider text-emerald-400">
                    {card.badge}
                  </div>
                  <div className="font-display text-sm font-bold text-white mt-1.5">
                    {card.main}
                  </div>
                  <div className="text-xs text-zinc-300 mt-1 leading-relaxed">
                    {card.sub}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {video.id === 'video-compare-visual-gate' && (
          <div className="grid grid-cols-3 gap-3">
            {[
              {
                step: 0,
                badge: '1. Compare 2 Envs',
                main: 'Staging vs Production',
                sub: 'Diffs HTTP headers, cookies & layout',
              },
              {
                step: 1,
                badge: '2. $0 Cost Gate & Accept',
                main: '< 0.1% Diff = $0 Cost',
                sub: 'Click Accept on expected UI changes',
              },
              {
                step: 2,
                badge: '3. Wipe Slider & Heatmap',
                main: '50/50 Visual Comparison',
                sub: 'Spot layout shifts immediately',
              },
            ].map((card) => {
              const active = stepIndex === card.step;
              return (
                <div
                  key={card.badge}
                  className={`rounded-md border p-4 transition-all ${
                    active
                      ? 'border-emerald-400 bg-emerald-500/15 text-white scale-[1.02]'
                      : 'border-zinc-800 bg-zinc-900/70 text-zinc-400'
                  }`}
                >
                  <div className="font-mono text-[11px] uppercase tracking-wider text-emerald-400">
                    {card.badge}
                  </div>
                  <div className="font-display text-sm font-bold text-white mt-1.5">
                    {card.main}
                  </div>
                  <div className="text-xs text-zinc-300 mt-1 leading-relaxed">
                    {card.sub}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {video.id === 'video-single-run-and-mcp' && (
          <div className="grid grid-cols-3 gap-3">
            {[
              {
                step: 0,
                badge: '1. Single Run View',
                main: 'All Headers & Screenshot',
                sub: 'Inspect one environment without diff noise',
              },
              {
                step: 1,
                badge: '2. Redirect Flow & curl',
                main: 'Zero-Secret curl Command',
                sub: 'Copy & reproduce any check locally',
              },
              {
                step: 2,
                badge: '3. CI/CD & MCP API',
                main: 'REST + 20 AI Agent Tools',
                sub: 'Automate gates in GitHub Actions or Cursor',
              },
            ].map((card) => {
              const active = stepIndex === card.step;
              return (
                <div
                  key={card.badge}
                  className={`rounded-md border p-4 transition-all ${
                    active
                      ? 'border-emerald-400 bg-emerald-500/15 text-white scale-[1.02]'
                      : 'border-zinc-800 bg-zinc-900/70 text-zinc-400'
                  }`}
                >
                  <div className="font-mono text-[11px] uppercase tracking-wider text-emerald-400">
                    {card.badge}
                  </div>
                  <div className="font-display text-sm font-bold text-white mt-1.5">
                    {card.main}
                  </div>
                  <div className="text-xs text-zinc-300 mt-1 leading-relaxed">
                    {card.sub}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Simple Progress Dots */}
      <div className="flex items-center justify-between text-xs text-zinc-400 pt-2 border-t border-zinc-800">
        <span>{activeChapter.detail}</span>
        <div className="flex items-center gap-1.5">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={`h-1.5 rounded-full transition-all ${
                i === stepIndex ? 'w-6 bg-emerald-400' : 'w-1.5 bg-zinc-700'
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
      className="flex-1 flex flex-col bg-background text-foreground"
    >
      {/* Single Ultra-Clean 38px Top Bar */}
      <header className="sticky top-0 z-20 border-b border-border bg-card">
        <div className="mx-auto max-w-[1440px] px-4 h-9.5 flex items-center justify-between gap-2 overflow-x-auto">
          {/* Left: Title + 6 Simple Slide Tabs */}
          <div className="flex items-center gap-2 shrink-0">
            <div className="flex items-center gap-1.5">
              <BookOpen className="h-3.5 w-3.5 text-foreground" />
              <h1 className="font-display text-xs font-bold text-foreground">
                5. About
              </h1>
            </div>

            <span className="text-border" aria-hidden="true">
              |
            </span>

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
                    className={`h-6.5 rounded px-2 text-xs transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'bg-primary text-primary-foreground font-semibold'
                        : 'text-muted-foreground hover:bg-muted hover:text-foreground'
                    }`}
                  >
                    <span className="font-mono font-bold mr-1">{slide.number}.</span>
                    <span>{slide.categoryLabel}</span>
                  </button>
                );
              })}
            </nav>
          </div>

          {/* Right: Simple Prev / Next + All 6 Overview Toggle */}
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => stepSlide(-1)}
              data-testid="slide-prev-btn"
              className="inline-flex h-6.5 items-center gap-1 rounded border border-border bg-background px-2 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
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
              className="inline-flex h-6.5 items-center gap-1 rounded bg-primary px-2.5 text-xs font-semibold text-primary-foreground hover:opacity-90 cursor-pointer"
            >
              <span>Next</span>
              <ArrowRight className="h-3 w-3" />
            </button>

            <span className="text-border" aria-hidden="true">
              |
            </span>

            <button
              type="button"
              onClick={() => setShowAllGrid((prev) => !prev)}
              data-testid="btn-about-mode-storyboard"
              className={`inline-flex h-6.5 items-center gap-1 rounded border px-2 text-xs font-medium cursor-pointer ${
                showAllGrid
                  ? 'border-primary bg-primary text-primary-foreground font-semibold'
                  : 'border-border bg-background text-muted-foreground hover:text-foreground'
              }`}
            >
              <LayoutGrid className="h-3 w-3" />
              <span>All 6</span>
            </button>
          </div>
        </div>
      </header>

      {/* Main Content Area: Clean, Breathable, Zero Clutter */}
      <div className="mx-auto w-full max-w-[1440px] flex-1 p-6">
        {!showAllGrid ? (
          <article
            data-testid={`active-slide-${currentSlide.id}`}
            className="rounded-lg border border-border bg-card overflow-hidden grid grid-cols-1 lg:grid-cols-12 divide-y lg:divide-y-0 lg:divide-x divide-border"
          >
            {/* LEFT HALF (5 Cols): Simple Title, 1-Sentence Summary, 3 Key Points & 1 Primary Action */}
            <div className="lg:col-span-5 p-6 sm:p-8 flex flex-col justify-between space-y-6">
              <div className="space-y-5">
                <div>
                  <div className="font-mono text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Slide {currentSlide.number} of 06 · {currentSlide.categoryLabel}
                  </div>
                  <h2 className="font-display text-2xl font-bold tracking-tight text-foreground mt-1 [text-wrap:balance]">
                    {currentSlide.title}
                  </h2>
                  <p className="mt-2 text-sm text-muted-foreground leading-relaxed">
                    {currentSlide.subtitle}
                  </p>
                </div>

                {/* 3 Simple Numbered Takeaways */}
                <div className="space-y-3 pt-2 border-t border-border">
                  {currentSlide.highlights.map((item, idx) => (
                    <div
                      key={item.title}
                      data-testid={`slide-highlight-${idx}`}
                      className="flex items-start gap-3"
                    >
                      <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-muted font-mono text-xs font-bold text-foreground">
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
              <div className="pt-4 border-t border-border flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleCtaClick(currentSlide.primaryCta)}
                  data-testid="slide-primary-cta"
                  className="inline-flex h-8.5 items-center gap-1.5 rounded-md bg-primary px-4 text-xs font-semibold text-primary-foreground hover:opacity-90 cursor-pointer"
                >
                  <span>{currentSlide.primaryCta.label}</span>
                </button>
                {currentSlide.secondaryCta && (
                  <button
                    type="button"
                    onClick={() => handleCtaClick(currentSlide.secondaryCta!)}
                    data-testid="slide-secondary-cta"
                    className="inline-flex h-8.5 items-center gap-1.5 rounded-md border border-border bg-background px-3.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
                  >
                    <span>{currentSlide.secondaryCta.label}</span>
                  </button>
                )}
              </div>
            </div>

            {/* RIGHT HALF (7 Cols): Clean Visual Walkthrough with Play, Voice Narration & Closed Captions */}
            <div className="lg:col-span-7 p-6 sm:p-8 bg-muted/15 flex flex-col justify-between space-y-4">
              {/* Simple 3-Button Media Header */}
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-foreground">
                  Visual Walkthrough: {currentVideo.title}
                </span>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    data-testid="studio-player-play-toggle"
                    className="inline-flex h-7 items-center gap-1 rounded border border-border bg-card px-2.5 text-xs font-medium text-foreground hover:bg-muted cursor-pointer"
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
                    className={`inline-flex h-7 items-center gap-1 rounded border px-2.5 text-xs font-medium cursor-pointer ${
                      voiceEnabled
                        ? 'border-emerald-600 bg-emerald-600 text-white font-semibold'
                        : 'border-border bg-card text-foreground hover:bg-muted'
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
                    className={`inline-flex h-7 items-center gap-1 rounded border px-2 text-xs font-medium cursor-pointer ${
                      captionsEnabled
                        ? 'border-foreground bg-foreground text-background font-semibold'
                        : 'border-border bg-card text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    <Captions className="h-3.5 w-3.5" />
                    <span>CC</span>
                  </button>
                </div>
              </div>

              {/* Clean Visual Card + Closed Caption Bar */}
              <div className="rounded-md border border-border overflow-hidden bg-zinc-950">
                <SimpleVisualWalkthrough
                  video={currentVideo}
                  stepIndex={stepIndex}
                />

                {captionsEnabled && (
                  <div
                    data-testid="studio-closed-caption-bar"
                    className="border-t border-zinc-800 bg-zinc-900 px-4 py-2.5 text-xs text-zinc-100 flex items-center gap-2"
                  >
                    <span className="shrink-0 rounded bg-zinc-800 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-400">
                      CC
                    </span>
                    <p className="leading-snug">“{activeChapter.narrationText}”</p>
                  </div>
                )}
              </div>

              {/* 3 Simple Clickable Step Buttons */}
              <div className="grid grid-cols-3 gap-2">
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
                      className={`rounded-md border p-2.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'border-foreground bg-card font-semibold'
                          : 'border-border bg-background/70 text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <div className="font-mono text-[10px] uppercase text-muted-foreground">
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
          /* Simple All-6 Overview Grid */
          <div
            data-testid="about-storyboard-grid"
            className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4"
          >
            {ABOUT_SLIDES.map((slide) => (
              <div
                key={slide.id}
                data-testid={`storyboard-card-${slide.number}`}
                onClick={() => {
                  setActiveSlideId(slide.id);
                  setShowAllGrid(false);
                }}
                className="rounded-lg border border-border bg-card p-5 flex flex-col justify-between space-y-4 hover:border-foreground transition-colors cursor-pointer"
              >
                <div className="space-y-2">
                  <div className="font-mono text-xs text-muted-foreground">
                    {slide.number} · {slide.categoryLabel}
                  </div>
                  <h2 className="font-display text-base font-bold text-foreground">
                    {slide.title}
                  </h2>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {slide.subtitle}
                  </p>
                </div>

                <div className="pt-2 border-t border-border flex items-center justify-between text-xs font-semibold text-foreground">
                  <span>View Slide {slide.number}</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
};
