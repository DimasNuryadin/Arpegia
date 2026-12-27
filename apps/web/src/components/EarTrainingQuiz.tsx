"use client";

import React, { useState, useCallback, useSyncExternalStore } from "react";
import {
  CHORD_QUIZ_QUALITIES,
  INTERVAL_ITEMS,
  generateEarQuestion,
  type EarQuizQuestion,
} from "../lib/theory-phase3";
import { guitarSynth } from "../lib/synth";
import { useLanguage } from "../context/LanguageContext";
import {
  Headphones,
  Volume2,
  ArrowRight,
  RotateCcw,
  CheckCircle2,
  XCircle,
  Trophy,
} from "lucide-react";

const STATS_KEY = "arpegia-ear-stats";
const STATS_EVENT = "arpegia-ear-stats-change";

interface EarStats {
  total: number;
  correct: number;
  streak: number;
  bestStreak: number;
}

const DEFAULT_STATS: EarStats = { total: 0, correct: 0, streak: 0, bestStreak: 0 };
let cachedRawStats: string | null = null;
let cachedParsedStats: EarStats = DEFAULT_STATS;

function readStats(): EarStats {
  if (typeof window === "undefined") return DEFAULT_STATS;
  try {
    const raw = window.localStorage.getItem(STATS_KEY);
    if (raw === cachedRawStats) return cachedParsedStats;
    cachedRawStats = raw;
    if (!raw) {
      cachedParsedStats = DEFAULT_STATS;
      return DEFAULT_STATS;
    }
    const parsed = JSON.parse(raw) as Partial<EarStats>;
    cachedParsedStats = {
      total: Number(parsed.total) || 0,
      correct: Number(parsed.correct) || 0,
      streak: Number(parsed.streak) || 0,
      bestStreak: Number(parsed.bestStreak) || 0,
    };
    return cachedParsedStats;
  } catch {
    return DEFAULT_STATS;
  }
}

function saveStats(next: EarStats): void {
  if (typeof window === "undefined") return;
  try {
    const raw = JSON.stringify(next);
    cachedRawStats = raw;
    cachedParsedStats = next;
    window.localStorage.setItem(STATS_KEY, raw);
  } catch {
    // ignore storage errors
  }
  window.dispatchEvent(new CustomEvent(STATS_EVENT));
}

function subscribeStats(cb: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  window.addEventListener(STATS_EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(STATS_EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

function getServerStats(): EarStats {
  return DEFAULT_STATS;
}

export function EarTrainingQuiz() {
  const { locale, t } = useLanguage();
  const stats = useSyncExternalStore(subscribeStats, readStats, getServerStats);

  const [quizMode, setQuizMode] = useState<"interval" | "chord">("interval");
  const [difficulty, setDifficulty] = useState<"beginner" | "pro">("beginner");
  const [question, setQuestion] = useState<EarQuizQuestion>(() =>
    generateEarQuestion("interval", "beginner", () => 0.35)
  );
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [hasPlayed, setHasPlayed] = useState<boolean>(false);

  const playQuestionAudio = useCallback((q: EarQuizQuestion) => {
    setHasPlayed(true);
    if (q.mode === "interval" && q.secondMidi !== undefined) {
      guitarSynth.playTabNote({ string: 5, fret: 0, midi: q.rootMidi, duration: 0.9 });
      setTimeout(() => {
        guitarSynth.playTabNote({
          string: 4,
          fret: 0,
          midi: q.secondMidi,
          duration: 1.1,
        });
      }, 520);
    } else if (q.chordSymbol) {
      guitarSynth.playChord(q.chordSymbol, 1.9);
    }
  }, []);

  const startNewQuestion = useCallback(
    (nextMode = quizMode, nextDiff = difficulty, autoPlay = true) => {
      const q = generateEarQuestion(nextMode, nextDiff);
      setQuestion(q);
      setSelectedAnswer(null);
      if (autoPlay) {
        playQuestionAudio(q);
      } else {
        setHasPlayed(false);
      }
    },
    [quizMode, difficulty, playQuestionAudio]
  );

  const handleAnswer = (answerId: string) => {
    if (selectedAnswer !== null) return;
    setSelectedAnswer(answerId);
    const isCorrect = answerId === question.correctId;
    const nextStreak = isCorrect ? stats.streak + 1 : 0;
    saveStats({
      total: stats.total + 1,
      correct: stats.correct + (isCorrect ? 1 : 0),
      streak: nextStreak,
      bestStreak: Math.max(stats.bestStreak, nextStreak),
    });
  };

  const accuracy =
    stats.total > 0 ? Math.round((stats.correct / stats.total) * 100) : 0;

  const isAnswered = selectedAnswer !== null;
  const isCorrect = isAnswered && selectedAnswer === question.correctId;

  const correctInterval =
    question.mode === "interval"
      ? INTERVAL_ITEMS.find((i) => i.id === question.correctId)
      : undefined;
  const correctChord =
    question.mode === "chord"
      ? CHORD_QUIZ_QUALITIES.find((q) => q.id === question.correctId)
      : undefined;

  return (
    <div className="space-y-4">
      {/* Stats Strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="studio-card rounded-xl p-3 font-mono">
          <div className="text-[10px] uppercase tracking-wider text-ink-muted">
            {t.theory.ear.scoreLabel}
          </div>
          <div className="text-xl font-bold text-ink-primary tabular-nums mt-0.5">
            {stats.correct}/{stats.total}
          </div>
        </div>
        <div className="studio-card rounded-xl p-3 font-mono">
          <div className="text-[10px] uppercase tracking-wider text-ink-muted">
            {t.theory.ear.accuracyLabel}
          </div>
          <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums mt-0.5">
            {accuracy}%
          </div>
        </div>
        <div className="studio-card rounded-xl p-3 font-mono">
          <div className="text-[10px] uppercase tracking-wider text-ink-muted">
            {t.theory.ear.streakLabel}
          </div>
          <div className="text-xl font-bold text-amber-600 dark:text-amber-400 tabular-nums mt-0.5">
            {stats.streak}
          </div>
        </div>
        <div className="studio-card rounded-xl p-3 font-mono flex items-center justify-between gap-2">
          <div>
            <div className="text-[10px] uppercase tracking-wider text-ink-muted inline-flex items-center gap-1">
              <Trophy className="w-3 h-3 text-amber-500" aria-hidden="true" />
              <span>{t.theory.ear.bestLabel}</span>
            </div>
            <div className="text-xl font-bold text-ink-primary tabular-nums mt-0.5">
              {stats.bestStreak}
            </div>
          </div>
          {stats.total > 0 && (
            <button
              type="button"
              onClick={() => saveStats(DEFAULT_STATS)}
              title={t.theory.ear.resetStats}
              aria-label={t.theory.ear.resetStats}
              className="p-2 rounded-lg bg-inset hover:bg-elevated border border-border-subtle text-ink-muted hover:text-ink-primary cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </div>

      {/* Main Interactive Quiz Card */}
      <div className="studio-card rounded-2xl p-4 sm:p-6 space-y-5">
        {/* Controls Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-500/12 border border-emerald-500/30 text-emerald-500">
              <Headphones className="w-4 h-4" aria-hidden="true" />
            </div>
            <div>
              <h3 className="text-sm sm:text-base font-semibold tracking-tight text-ink-primary">
                {t.theory.ear.title}
              </h3>
              <p className="text-xs text-ink-secondary">
                {t.theory.ear.subtitle}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* Mode Switch */}
            <div className="inline-flex p-0.5 rounded-lg bg-inset border border-border-subtle">
              <button
                type="button"
                onClick={() => {
                  setQuizMode("interval");
                  startNewQuestion("interval", difficulty, false);
                }}
                className={`h-8 px-3 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                  quizMode === "interval"
                    ? "bg-surface text-ink-primary font-semibold shadow-xs"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                {t.theory.ear.modeInterval}
              </button>
              <button
                type="button"
                onClick={() => {
                  setQuizMode("chord");
                  startNewQuestion("chord", difficulty, false);
                }}
                className={`h-8 px-3 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                  quizMode === "chord"
                    ? "bg-surface text-ink-primary font-semibold shadow-xs"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                {t.theory.ear.modeChord}
              </button>
            </div>

            {/* Difficulty Switch */}
            <div className="inline-flex p-0.5 rounded-lg bg-inset border border-border-subtle">
              <button
                type="button"
                onClick={() => {
                  setDifficulty("beginner");
                  startNewQuestion(quizMode, "beginner", false);
                }}
                className={`h-8 px-2.5 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                  difficulty === "beginner"
                    ? "bg-ink-primary text-canvas font-semibold"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                {t.theory.ear.beginner}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDifficulty("pro");
                  startNewQuestion(quizMode, "pro", false);
                }}
                className={`h-8 px-2.5 rounded-md text-xs font-mono cursor-pointer transition-colors ${
                  difficulty === "pro"
                    ? "bg-ink-primary text-canvas font-semibold"
                    : "text-ink-muted hover:text-ink-primary"
                }`}
              >
                {t.theory.ear.pro}
              </button>
            </div>
          </div>
        </div>

        {/* Play Prompt Area */}
        <div className="rounded-xl bg-inset border border-border-subtle p-5 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="text-center sm:text-left">
            <div className="text-sm font-semibold text-ink-primary">
              {quizMode === "interval"
                ? t.theory.ear.promptInterval
                : t.theory.ear.promptChord}
            </div>
            <div className="text-xs text-ink-muted mt-0.5">
              {hasPlayed ? t.theory.ear.hintPlayed : t.theory.ear.hintPressPlay}
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => playQuestionAudio(question)}
              className="inline-flex items-center gap-2 min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-mono font-semibold cursor-pointer active:scale-95 shadow-sm"
            >
              <Volume2 className="w-4 h-4" aria-hidden="true" />
              <span>{hasPlayed ? t.theory.ear.replay : t.theory.ear.playQuestion}</span>
            </button>

            <button
              type="button"
              onClick={() => startNewQuestion(quizMode, difficulty, true)}
              className="inline-flex items-center gap-1.5 min-h-[42px] px-3.5 py-2 rounded-xl bg-elevated hover:bg-surface border border-border-strong text-xs font-mono font-semibold text-ink-primary cursor-pointer active:scale-95"
            >
              <span>{t.theory.ear.next}</span>
              <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Answer Options Grid */}
        <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5">
          {question.optionIds.map((optId) => {
            const isChoiceCorrect = optId === question.correctId;
            const isChosen = selectedAnswer === optId;

            let labelMain = optId;
            let labelSub = "";
            if (quizMode === "interval") {
              const item = INTERVAL_ITEMS.find((i) => i.id === optId);
              labelMain = item?.shortLabel || optId;
              labelSub = item ? (locale === "id" ? item.nameId : item.nameEn) : "";
            } else {
              const item = CHORD_QUIZ_QUALITIES.find((q) => q.id === optId);
              labelMain = item ? (locale === "id" ? item.nameId : item.nameEn) : optId;
              labelSub = item ? (locale === "id" ? item.hintId : item.hintEn) : "";
            }

            const styleClass = isAnswered
              ? isChoiceCorrect
                ? "bg-emerald-500/18 border-emerald-500 text-emerald-700 dark:text-emerald-300"
                : isChosen
                ? "bg-rose-500/18 border-rose-500 text-rose-700 dark:text-rose-300"
                : "bg-inset border-border-subtle text-ink-muted opacity-60"
              : "bg-inset hover:bg-elevated border-border-subtle hover:border-border-strong text-ink-primary";

            return (
              <button
                key={optId}
                type="button"
                disabled={isAnswered}
                onClick={() => handleAnswer(optId)}
                className={`min-h-[60px] p-3 rounded-xl border text-left transition-all cursor-pointer active:scale-95 disabled:cursor-default ${styleClass}`}
              >
                <div className="font-mono font-bold text-sm">{labelMain}</div>
                <div className="text-[11px] opacity-80 truncate mt-0.5">
                  {labelSub}
                </div>
              </button>
            );
          })}
        </div>

        {/* Feedback Banner */}
        {isAnswered && (
          <div
            className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs ${
              isCorrect
                ? "bg-emerald-500/12 border-emerald-500/40 text-emerald-800 dark:text-emerald-200"
                : "bg-rose-500/12 border-rose-500/40 text-rose-800 dark:text-rose-200"
            }`}
          >
            <div className="flex items-center gap-2">
              {isCorrect ? (
                <CheckCircle2 className="w-4 h-4 flex-shrink-0 text-emerald-500" aria-hidden="true" />
              ) : (
                <XCircle className="w-4 h-4 flex-shrink-0 text-rose-500" aria-hidden="true" />
              )}
              <span>
                <strong>
                  {isCorrect ? t.theory.ear.correctMsg : t.theory.ear.wrongMsg}
                </strong>{" "}
                {correctInterval && (
                  <>
                    — <strong>{correctInterval.shortLabel}</strong> (
                    {locale === "id"
                      ? correctInterval.nameId
                      : correctInterval.nameEn}
                    , {t.theory.ear.songHintLabel}:{" "}
                    <em>{correctInterval.songHint}</em>)
                  </>
                )}
                {correctChord && question.chordSymbol && (
                  <>
                    — <strong>{question.chordSymbol}</strong> (
                    {locale === "id" ? correctChord.nameId : correctChord.nameEn}
                    )
                  </>
                )}
              </span>
            </div>

            <button
              type="button"
              onClick={() => startNewQuestion(quizMode, difficulty, true)}
              className="self-start sm:self-auto px-3 py-1.5 rounded-lg bg-surface border border-border-strong font-mono font-semibold text-ink-primary cursor-pointer hover:bg-elevated"
            >
              {t.theory.ear.next} →
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
