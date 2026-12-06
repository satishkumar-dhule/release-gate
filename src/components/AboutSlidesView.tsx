import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Captions,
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
import {
  HairlineExploded,
  HairlineInteractiveStage,
  HairlinePatch,
  HairlineRouter,
  HairlineSieve,
  HairlineTerminal,
  HairlineVault,
  type HairlineFigureId,
} from './ui/HairlineFigures';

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

function defaultFigureKeyForSlide(slideId: string): HairlineFigureId {
  switch (slideId) {
    case 'slide-what-it-does':
      return 'router';
    case 'slide-when-to-use':
      return 'relay';
    case 'slide-how-it-works':
      return 'exploded';
    case 'slide-compare-vs-single':
      return 'sieve';
    case 'slide-cost-and-waivers':
      return 'vault';
    case 'slide-automation-mcp':
      return 'terminal';
    default:
      return 'router';
  }
}

/**
 * Hallmark Cobalt + @lucasmarkes/hairline Interactive Visual Stage.
 * Renders the genuine 5:4 isometric pointer-reactive Hairline figures alongside a 3-step ruled ledger.
 */
const SimpleVisualWalkthrough: React.FC<{
  video: AppWalkthroughVideo;
  stepIndex: number;
  slideId: string;
}> = ({ video, stepIndex, slideId }) => {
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
      className="relative w-full bg-[var(--sc-surface)] text-foreground flex flex-col justify-between select-none overflow-hidden"
    >
      {/* Top Minimal Step Header */}
      <div className="relative flex items-center justify-between border-b border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/55 px-4 py-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-primary">
            [{activeChapter.timeLabel} / 03]
          </span>
          <span className="font-display text-xs font-bold text-foreground truncate">
            {activeChapter.title}
          </span>
        </div>
        <span className="font-mono text-[11px] text-muted-foreground shrink-0">
          {video.title}
        </span>
      </div>

      {/* Center @lucasmarkes/hairline Interactive Diagram + Editorial 3-Step Ruled Ledger */}
      <div className="relative grid grid-cols-1 xl:grid-cols-12 divide-y xl:divide-y-0 xl:divide-x divide-[var(--sc-hairline)] items-stretch">
        <div className="xl:col-span-7 p-3 bg-[var(--sc-surface)]">
          <HairlineInteractiveStage
            key={slideId}
            defaultFigure={defaultFigureKeyForSlide(slideId)}
          />
        </div>

        <div className="xl:col-span-5 flex flex-col justify-between divide-y divide-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/25">
          <div className="divide-y divide-[var(--sc-hairline)]">
            {cards.map((card) => {
              const active = stepIndex === card.step;
              return (
                <div
                  key={card.badge}
                  className={`px-3.5 py-2.5 transition-colors ${
                    active
                      ? 'bg-[var(--sc-accent)]/[0.06] border-l-2 border-l-primary'
                      : 'text-muted-foreground'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-bold text-primary">
                      {card.badge}
                    </span>
                    {active && (
                      <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary">
                        ACTIVE
                      </span>
                    )}
                  </div>
                  <div className="font-display text-xs font-bold text-foreground mt-0.5">
                    {card.main}
                  </div>
                  <div className="text-[11px] text-muted-foreground mt-0.5 leading-snug">
                    {card.sub}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Slide Architectural Telemetry Footer */}
          <div className="p-3.5 bg-[var(--sc-surface)] font-mono text-[11px] space-y-1.5">
            <div className="flex items-center justify-between text-muted-foreground">
              <span>ENGINE // @lucasmarkes/hairline</span>
              <span className="text-primary font-bold">5:4 ISO SVG</span>
            </div>
            <div className="flex items-center justify-between text-foreground font-semibold">
              <span>
                {video.id === 'video-compare-visual-gate'
                  ? '3-Layer Gate · <0.1% = $0'
                  : video.id === 'video-single-run-and-mcp'
                  ? 'Zero-Secret curl --resolve'
                  : 'PoPs: NRT · FRA · IAD · LHR'}
              </span>
              <span className="text-emerald-700 dark:text-emerald-400">VERIFIED</span>
            </div>
          </div>
        </div>
      </div>

      {/* Crisp Ruled Progress Bar */}
      <div className="relative flex items-center justify-between text-xs text-muted-foreground px-4 py-2 border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/45">
        <span className="truncate pr-3 font-mono text-[11px]">{activeChapter.detail}</span>
        <div className="flex items-center gap-1.5 shrink-0">
          {[0, 1, 2].map((i) => (
            <span
              key={i}
              className={`h-1.5 transition-all duration-300 ${
                i === stepIndex ? 'w-6 bg-primary' : 'w-2 bg-[var(--sc-hairline-strong)]'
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
      className="flex-1 min-h-0 flex flex-col bg-background text-foreground lg:overflow-hidden"
    >
      {/* Row 1: Unified Architectural Header matching 1. Sites, 2. Compare, 3. Configure, 4. Automate */}
      <div className="sc-toolbar">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 min-w-0">
          <div className="flex items-center gap-2">
            <BookOpen className="h-3.5 w-3.5 text-primary" />
            <h1 className="font-display text-sm font-bold tracking-tight text-foreground">
              5. About
            </h1>
          </div>
          <span className="text-[var(--sc-hairline-strong)]" aria-hidden="true">
            ·
          </span>
          <span className="font-mono text-xs font-semibold text-primary">
            CHAPTER {currentSlide.number} / 06
          </span>
          <span className="hidden sm:inline text-[var(--sc-hairline-strong)]" aria-hidden="true">
            ·
          </span>
          <span className="hidden sm:inline text-xs font-medium text-muted-foreground truncate">
            {currentSlide.categoryLabel} — Interactive @lucasmarkes/hairline Architecture Blueprint
          </span>
        </div>

        {/* Right: Physical Keycap Prev / Next + All 6 Storyboard Toggle */}
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => stepSlide(-1)}
            data-testid="slide-prev-btn"
            className="sc-btn sc-btn-sm sc-btn-secondary"
          >
            <ArrowLeft className="h-3 w-3" />
            <span>Prev</span>
          </button>
          <span className="font-mono text-xs text-muted-foreground px-1.5 tabular-nums">
            {activeIndex + 1} / {ABOUT_SLIDES.length}
          </span>
          <button
            type="button"
            onClick={() => stepSlide(1)}
            data-testid="slide-next-btn"
            className="sc-btn sc-btn-sm sc-btn-primary"
          >
            <span>Next</span>
            <ArrowRight className="h-3 w-3" />
          </button>

          <span className="h-3.5 w-px bg-[var(--sc-hairline)] mx-0.5" aria-hidden="true" />

          <button
            type="button"
            onClick={() => setShowAllGrid((prev) => !prev)}
            data-testid="btn-about-mode-storyboard"
            className={`sc-btn sc-btn-sm ${
              showAllGrid ? 'sc-btn-primary' : 'sc-btn-secondary'
            }`}
          >
            <LayoutGrid className="h-3 w-3" />
            <span>All 6</span>
          </button>
        </div>
      </div>

      {/* Row 2: Unified Subtoolbar Section Switcher with Bottom-Underlined Architectural Tabs */}
      <div className="sc-subtoolbar py-0">
        <nav
          aria-label="About slides"
          className="flex items-center gap-5 h-10 overflow-x-auto"
        >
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
                className={`relative inline-flex h-10 items-center gap-1.5 text-xs whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  active
                    ? 'font-semibold text-foreground'
                    : 'font-medium text-muted-foreground hover:text-foreground'
                }`}
              >
                <span className="font-mono font-bold text-primary">{slide.number}.</span>
                <span>{slide.categoryLabel}</span>
                {active && (
                  <motion.span
                    layoutId="about-slide-tab-line"
                    transition={{ type: 'spring', stiffness: 480, damping: 36 }}
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-0.5 bg-primary"
                  />
                )}
              </button>
            );
          })}
        </nav>

        <div className="hidden lg:flex items-center gap-2 font-mono text-[11px] text-muted-foreground tabular-nums">
          <span>Use</span>
          <kbd className="sc-kbd">←</kbd>
          <kbd className="sc-kbd">→</kbd>
          <span>keys to step chapters</span>
        </div>
      </div>

      {/* Main Content Area: Full-Bleed Ruled Architectural Split Pane (No floating card-in-card cages) */}
      <div className="flex-1 min-h-0 flex flex-col lg:overflow-hidden bg-[var(--sc-surface)]">
        {!showAllGrid ? (
          <article
            data-testid={`active-slide-${currentSlide.id}`}
            className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-12 items-stretch divide-y lg:divide-y-0 lg:divide-x divide-[var(--sc-hairline)]"
          >
            {/* LEFT HALF (5 Cols): Architectural Thesis, 3 Ruled Ledger Rows & Keycap Actions */}
            <div className="lg:col-span-5 flex flex-col justify-between h-full min-h-0 overflow-y-auto divide-y divide-[var(--sc-hairline)]">
              <div className="p-6 sm:p-7 space-y-3">
                <div className="flex items-center justify-between font-mono text-[11px] uppercase tracking-widest text-primary font-semibold">
                  <span>
                    STEP {currentSlide.number} OF 06 · {currentSlide.categoryLabel}
                  </span>
                  <span>SPEC REV 4.2</span>
                </div>
                <h2 className="font-display text-2xl sm:text-[28px] font-bold tracking-tight text-foreground leading-[1.08] [text-wrap:balance]">
                  {currentSlide.title}
                </h2>
                <p className="text-sm text-muted-foreground leading-relaxed">
                  {currentSlide.subtitle}
                </p>
              </div>

              {/* 3 Ruled 1px Hairline Ledger Takeaways (Unslop: no rounded number circles) */}
              <div className="divide-y divide-[var(--sc-hairline)] flex-1">
                {currentSlide.highlights.map((item, idx) => (
                  <div
                    key={item.title}
                    data-testid={`slide-highlight-${idx}`}
                    className="px-6 py-4 flex items-start gap-4 hover:bg-[var(--sc-surface-soft)]/50 transition-colors"
                  >
                    <span className="font-display text-xl font-bold text-primary tabular-nums leading-none pt-0.5">
                      0{idx + 1}
                    </span>
                    <div className="min-w-0">
                      <h3 className="font-display text-sm font-bold text-foreground">
                        {item.title}
                      </h3>
                      <p className="text-xs text-muted-foreground leading-relaxed mt-1">
                        {item.body}
                      </p>
                    </div>
                  </div>
                ))}
              </div>

              {/* Physical Keycap Actions Footer */}
              <div className="px-6 py-4 bg-[var(--sc-surface-soft)]/40 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleCtaClick(currentSlide.primaryCta)}
                    data-testid="slide-primary-cta"
                    className="sc-btn sc-btn-primary h-9 px-4"
                  >
                    <span>{currentSlide.primaryCta.label}</span>
                  </button>
                  {currentSlide.secondaryCta && (
                    <button
                      type="button"
                      onClick={() => handleCtaClick(currentSlide.secondaryCta!)}
                      data-testid="slide-secondary-cta"
                      className="sc-btn sc-btn-secondary h-9 px-3.5"
                    >
                      <span>{currentSlide.secondaryCta.label}</span>
                    </button>
                  )}
                </div>
                <span className="font-mono text-[11px] text-muted-foreground tabular-nums">
                  SLIDE 0{activeIndex + 1} / 0{ABOUT_SLIDES.length}
                </span>
              </div>
            </div>

            {/* RIGHT HALF (7 Cols): @lucasmarkes/hairline Interactive Visual Stage & Chapter Strip */}
            <div className="lg:col-span-7 flex flex-col justify-between h-full min-h-0 overflow-y-auto divide-y divide-[var(--sc-hairline)] bg-[var(--sc-surface-soft)]/20">
              {/* Media Controls Header */}
              <div className="shrink-0 px-5 py-2.5 flex items-center justify-between bg-[var(--sc-surface)]">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-primary">
                    LIVE STAGE
                  </span>
                  <span className="text-xs font-semibold text-foreground">
                    {currentVideo.title}
                  </span>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setIsPlaying((p) => !p)}
                    data-testid="studio-player-play-toggle"
                    className="sc-btn sc-btn-sm sc-btn-secondary"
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
                    className={`sc-btn sc-btn-sm ${
                      voiceEnabled ? 'sc-btn-primary' : 'sc-btn-secondary'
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
                    className={`sc-btn sc-btn-sm ${
                      captionsEnabled
                        ? 'sc-btn-accent'
                        : 'sc-btn-secondary text-muted-foreground'
                    }`}
                  >
                    <Captions className="h-3.5 w-3.5" />
                    <span>CC</span>
                  </button>
                </div>
              </div>

              {/* Interactive Hairline Visual Stage + Fixed-Height Closed Caption Bar */}
              <div className="flex-1 min-h-0 flex flex-col justify-between bg-[var(--sc-surface)]">
                <SimpleVisualWalkthrough
                  video={currentVideo}
                  stepIndex={stepIndex}
                  slideId={currentSlide.id}
                />

                <div
                  data-testid="studio-closed-caption-bar"
                  className="shrink-0 min-h-[42px] border-t border-[var(--sc-hairline)] bg-[var(--sc-surface-soft)] px-5 py-2 text-xs text-foreground flex items-center gap-2.5"
                >
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-primary shrink-0">
                    [CC]
                  </span>
                  <p className="leading-snug truncate text-muted-foreground">
                    {captionsEnabled
                      ? `“${activeChapter.narrationText}”`
                      : 'Captions hidden — click CC above to show'}
                  </p>
                </div>
              </div>

              {/* 3 Ruled Clickable Chapter Keycaps */}
              <div className="shrink-0 grid grid-cols-3 divide-x divide-[var(--sc-hairline)] bg-[var(--sc-surface)]">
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
                      className={`p-3.5 text-left transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--sc-accent)]/[0.08] border-t-2 border-t-primary'
                          : 'hover:bg-[var(--sc-surface-soft)]'
                      }`}
                    >
                      <div
                        className={`font-mono text-[10px] uppercase ${
                          active ? 'text-primary font-bold' : 'text-muted-foreground'
                        }`}
                      >
                        {chap.timeLabel}
                      </div>
                      <div className="font-display text-xs font-bold text-foreground mt-0.5 truncate">
                        {chap.title}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </article>
        ) : (
          /* Full-Bleed Ruled All-6 Storyboard Matrix with Genuine @lucasmarkes/hairline Figures */
          <div
            data-testid="about-storyboard-grid"
            className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--sc-hairline)] border-b border-[var(--sc-hairline)] overflow-y-auto"
          >
            {ABOUT_SLIDES.map((slide, idx) => (
              <div
                key={slide.id}
                data-testid={`storyboard-card-${slide.number}`}
                onClick={() => {
                  setActiveSlideId(slide.id);
                  setShowAllGrid(false);
                }}
                className="p-5 flex flex-col justify-between gap-4 border-b border-[var(--sc-hairline)] hover:bg-[var(--sc-surface-soft)]/50 transition-colors cursor-pointer"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between font-mono text-xs font-bold text-primary">
                    <span>
                      {slide.number} // {slide.categoryLabel}
                    </span>
                    <span>[FIG.0{idx + 1}]</span>
                  </div>
                  <h2 className="font-display text-lg font-bold text-foreground">
                    {slide.title}
                  </h2>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    {slide.subtitle}
                  </p>
                </div>

                <div className="my-auto">
                  {idx === 0 && <HairlineRouter popCode="IAD" />}
                  {idx === 1 && <HairlinePatch />}
                  {idx === 2 && <HairlineExploded activeLayer={1} />}
                  {idx === 3 && <HairlineSieve />}
                  {idx === 4 && <HairlineVault />}
                  {idx === 5 && <HairlineTerminal />}
                </div>

                <div className="pt-3 border-t border-[var(--sc-hairline)] flex items-center justify-between text-xs font-bold text-foreground">
                  <span>Open Chapter {slide.number}</span>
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
