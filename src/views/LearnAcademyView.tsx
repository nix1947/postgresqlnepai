import React, { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  Award,
  Bookmark,
  BookOpen,
  Calculator,
  CheckCircle2,
  ClipboardList,
  ExternalLink,
  GraduationCap,
  RotateCw,
  Search,
  Shuffle,
  Sparkles,
} from 'lucide-react';
import { ACADEMY_TRACKS_YEAR_1_2 } from '../data/academyCurriculumA';
import { ACADEMY_TRACKS_YEAR_3_4 } from '../data/academyCurriculumB';
import { ACADEMY_TRACK_QUANT_FORMULAS } from '../data/academyQuantFormulas';
import { ACADEMY_CASE_STUDIES, ACADEMY_GLOSSARY } from '../data/academyGlossaryAndCases';
import {
  EMPTY_ACADEMY_PROGRESS,
  type AcademyLesson,
  type AcademyProgress,
  type AcademyQuizQuestion,
  type AcademyYear,
} from '../data/academyTypes';
import { AcademyPracticeLab } from '../components/academy/AcademyPracticeLab';

const STORAGE_KEY = 'nepse_academy_progress_v1';
const ALL_TRACKS = [...ACADEMY_TRACKS_YEAR_1_2, ...ACADEMY_TRACKS_YEAR_3_4, ACADEMY_TRACK_QUANT_FORMULAS];
const ALL_LESSONS: AcademyLesson[] = ALL_TRACKS.flatMap((t) => t.lessons);
const ALL_EXAM_QUESTIONS: Array<AcademyQuizQuestion & { year: AcademyYear; lessonTitle: string }> =
  ALL_LESSONS.flatMap((l) =>
    l.quiz.map((q) => ({ ...q, year: l.year, lessonTitle: l.title }))
  );

const GLOSSARY_CATEGORIES = [
  'All',
  'Investing',
  'Accounting',
  'Corporate Finance',
  'Valuation',
  'Startup & Business',
  'Audit & Forensics',
  'Risk & Portfolio',
  'Trading & TA',
  'NEPSE & Microstructure',
] as const;

type AcademyTab = 'curriculum' | 'lab' | 'cases' | 'glossary' | 'exam';

interface LearnAcademyViewProps {
  onNavigateTab?: (tabId: string) => void;
}

function loadProgress(): AcademyProgress {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_ACADEMY_PROGRESS;
    const parsed = JSON.parse(raw) as Partial<AcademyProgress>;
    return {
      ...EMPTY_ACADEMY_PROGRESS,
      ...parsed,
      completedLessons: Array.isArray(parsed.completedLessons) ? parsed.completedLessons : [],
      bookmarkedLessons: Array.isArray(parsed.bookmarkedLessons) ? parsed.bookmarkedLessons : [],
      masteredTerms: Array.isArray(parsed.masteredTerms) ? parsed.masteredTerms : [],
      completedCases: Array.isArray(parsed.completedCases) ? parsed.completedCases : [],
      quizScores: parsed.quizScores && typeof parsed.quizScores === 'object' ? parsed.quizScores : {},
      caseDrafts: parsed.caseDrafts && typeof parsed.caseDrafts === 'object' ? parsed.caseDrafts : {},
    };
  } catch {
    return EMPTY_ACADEMY_PROGRESS;
  }
}

export const LearnAcademyView: React.FC<LearnAcademyViewProps> = ({ onNavigateTab }) => {
  const [tab, setTab] = useState<AcademyTab>('curriculum');
  const [progress, setProgress] = useState<AcademyProgress>(() => loadProgress());

  // Curriculum state
  const [yearFilter, setYearFilter] = useState<number>(0); // 0 = all years
  const [lessonQuery, setLessonQuery] = useState<string>('');
  const [selectedLessonId, setSelectedLessonId] = useState<string>(ALL_LESSONS[0]?.id ?? '');
  const [lessonAnswers, setLessonAnswers] = useState<Record<string, number>>({});
  const [lessonQuizSubmitted, setLessonQuizSubmitted] = useState(false);

  // Glossary state
  const [termQuery, setTermQuery] = useState('');
  const [termCategory, setTermCategory] = useState<string>('All');
  const [termLevel, setTermLevel] = useState<string>('All');
  const [glossaryMode, setGlossaryMode] = useState<'grid' | 'flashcards'>('grid');
  const [cardIndex, setCardIndex] = useState<number>(0);
  const [cardFlipped, setCardFlipped] = useState<boolean>(false);

  // Cases state
  const [selectedCaseId, setSelectedCaseId] = useState<string>(ACADEMY_CASE_STUDIES[0]?.id ?? '');
  const [revealedCases, setRevealedCases] = useState<Record<string, boolean>>({});

  // Mastery Exam state
  const [examAnswers, setExamAnswers] = useState<Record<string, number>>({});
  const [examSubmitted, setExamSubmitted] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progress));
    } catch {
      // ignore storage quota failures
    }
  }, [progress]);

  const visibleTracks = useMemo(() => {
    const q = lessonQuery.trim().toLowerCase();
    const byYear = yearFilter === 0 ? ALL_TRACKS : ALL_TRACKS.filter((t) => t.year === yearFilter);
    if (!q) return byYear;
    return byYear
      .map((t) => ({
        ...t,
        lessons: t.lessons.filter(
          (l) =>
            l.title.toLowerCase().includes(q) ||
            l.summary.toLowerCase().includes(q) ||
            t.title.toLowerCase().includes(q) ||
            l.objectives.some((o) => o.toLowerCase().includes(q))
        ),
      }))
      .filter((t) => t.lessons.length > 0);
  }, [yearFilter, lessonQuery]);

  const activeLessonIndex = useMemo(
    () => Math.max(0, ALL_LESSONS.findIndex((l) => l.id === selectedLessonId)),
    [selectedLessonId]
  );
  const activeLesson = ALL_LESSONS[activeLessonIndex] ?? ALL_LESSONS[0];

  useEffect(() => {
    if (tab !== 'curriculum') return;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (e.key === 'ArrowRight' && activeLessonIndex < ALL_LESSONS.length - 1) {
        setSelectedLessonId(ALL_LESSONS[activeLessonIndex + 1].id);
        setLessonAnswers({});
        setLessonQuizSubmitted(false);
      } else if (e.key === 'ArrowLeft' && activeLessonIndex > 0) {
        setSelectedLessonId(ALL_LESSONS[activeLessonIndex - 1].id);
        setLessonAnswers({});
        setLessonQuizSubmitted(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [tab, activeLessonIndex]);
  const activeTrack = ALL_TRACKS.find((t) => t.id === activeLesson?.trackId);

  const openLesson = (id: string) => {
    setSelectedLessonId(id);
    setLessonAnswers({});
    setLessonQuizSubmitted(false);
    setTab('curriculum');
  };

  const toggleLessonComplete = (id: string) => {
    setProgress((prev) => {
      const exists = prev.completedLessons.includes(id);
      return {
        ...prev,
        completedLessons: exists
          ? prev.completedLessons.filter((x) => x !== id)
          : [...prev.completedLessons, id],
      };
    });
  };

  const toggleBookmark = (id: string) => {
    setProgress((prev) => {
      const exists = prev.bookmarkedLessons.includes(id);
      return {
        ...prev,
        bookmarkedLessons: exists
          ? prev.bookmarkedLessons.filter((x) => x !== id)
          : [...prev.bookmarkedLessons, id],
      };
    });
  };

  const toggleMasteredTerm = (id: string) => {
    setProgress((prev) => {
      const exists = prev.masteredTerms.includes(id);
      return {
        ...prev,
        masteredTerms: exists
          ? prev.masteredTerms.filter((x) => x !== id)
          : [...prev.masteredTerms, id],
      };
    });
  };

  const submitLessonQuiz = () => {
    if (!activeLesson) return;
    let score = 0;
    for (const q of activeLesson.quiz) {
      if (lessonAnswers[q.id] === q.correctIndex) score++;
    }
    const total = activeLesson.quiz.length;
    const passed = total === 0 || score / total >= 0.7;
    setLessonQuizSubmitted(true);
    setProgress((prev) => ({
      ...prev,
      quizScores: {
        ...prev.quizScores,
        [activeLesson.id]: { score, total, passed, takenAt: new Date().toISOString() },
      },
      completedLessons:
        passed && !prev.completedLessons.includes(activeLesson.id)
          ? [...prev.completedLessons, activeLesson.id]
          : prev.completedLessons,
    }));
  };

  const filteredTerms = useMemo(() => {
    const q = termQuery.trim().toLowerCase();
    return ACADEMY_GLOSSARY.filter((t) => {
      if (termCategory !== 'All' && t.category !== termCategory) return false;
      if (termLevel !== 'All' && t.level !== termLevel) return false;
      if (!q) return true;
      return (
        t.term.toLowerCase().includes(q) ||
        t.definition.toLowerCase().includes(q) ||
        t.category.toLowerCase().includes(q)
      );
    });
  }, [termQuery, termCategory, termLevel]);

  const activeCase =
    ACADEMY_CASE_STUDIES.find((c) => c.id === selectedCaseId) ?? ACADEMY_CASE_STUDIES[0];

  const handleSubmitExam = () => {
    let score = 0;
    for (const q of ALL_EXAM_QUESTIONS) {
      if (examAnswers[q.id] === q.correctIndex) score++;
    }
    setExamSubmitted(true);
    setProgress((prev) => {
      const prevBest = prev.masteryExamBest?.score ?? -1;
      if (score >= prevBest) {
        return {
          ...prev,
          masteryExamBest: {
            score,
            total: ALL_EXAM_QUESTIONS.length,
            takenAt: new Date().toISOString(),
          },
        };
      }
      return prev;
    });
  };

  const overallPct = Math.round(
    (progress.completedLessons.length / Math.max(1, ALL_LESSONS.length)) * 100
  );

  const yearStats = useMemo(
    () =>
      ([1, 2, 3, 4] as AcademyYear[]).map((yr) => {
        const list = ALL_LESSONS.filter((l) => l.year === yr);
        const done = list.filter((l) => progress.completedLessons.includes(l.id)).length;
        return { year: yr, done, total: list.length, pct: Math.round((done / Math.max(1, list.length)) * 100) };
      }),
    [progress.completedLessons]
  );

  const nextLesson = ALL_LESSONS[activeLessonIndex + 1] ?? null;
  const prevLesson = ALL_LESSONS[activeLessonIndex - 1] ?? null;

  const examScore = useMemo(() => {
    if (!examSubmitted) return 0;
    return ALL_EXAM_QUESTIONS.reduce((acc, q) => acc + (examAnswers[q.id] === q.correctIndex ? 1 : 0), 0);
  }, [examSubmitted, examAnswers]);

  return (
    <div className="space-y-4">
      {/* Academy Header & 4-Year Progress */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <GraduationCap className="w-5 h-5 text-blue-600 dark:text-blue-400" />
              <h2 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100">
                Finance, Business &amp; Trading Academy
              </h2>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800">
                4-Year Curriculum · Beginner → Pro
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Complete business school &amp; market mastery: Patience, Accounting, Corporate Finance, Valuation, Startups, Audit Forensics, Risk Management, Technical Trends, and NEPSE Smart Money.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 bg-slate-100 dark:bg-slate-950 p-1 rounded-lg border border-slate-200 dark:border-slate-800 shrink-0">
            {[
              { id: 'curriculum' as const, label: 'Curriculum', icon: BookOpen },
              { id: 'lab' as const, label: 'Practice Lab', icon: Calculator },
              { id: 'cases' as const, label: 'Cases', icon: ClipboardList },
              { id: 'glossary' as const, label: 'Glossary', icon: Search },
              { id: 'exam' as const, label: 'Mastery Exam', icon: Award },
            ].map((t) => {
              const Icon = t.icon;
              const active = tab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-900'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  {t.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-6 gap-2.5">
          <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
            <div className="text-[10px] uppercase text-slate-500">Overall Mastery</div>
            <div className="font-mono font-bold text-base text-blue-600 dark:text-blue-400">{overallPct}%</div>
            <div className="text-[10px] text-slate-500">
              {progress.completedLessons.length}/{ALL_LESSONS.length} lessons
            </div>
          </div>
          {yearStats.map((ys) => (
            <button
              key={ys.year}
              type="button"
              onClick={() => {
                setYearFilter(ys.year);
                setTab('curriculum');
              }}
              className="text-left rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-blue-400 p-2.5 transition-colors"
            >
              <div className="flex justify-between text-[10px] uppercase text-slate-500">
                <span>Year {ys.year}</span>
                <span className="font-mono">{ys.done}/{ys.total}</span>
              </div>
              <div className="mt-1.5 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div className="h-full bg-emerald-500 rounded-full" style={{ width: `${ys.pct}%` }} />
              </div>
              <div className="mt-1 text-[10px] text-slate-500 truncate">
                {ys.year === 1 ? 'Mindset & Accounting' : ys.year === 2 ? 'Corp Fin & Valuation' : ys.year === 3 ? 'Audit & Risk Science' : 'Pro Trading & Flow'}
              </div>
            </button>
          ))}
          <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5">
            <div className="text-[10px] uppercase text-slate-500">Terms / Cases</div>
            <div className="font-mono font-bold text-base text-slate-900 dark:text-slate-100">
              {progress.masteredTerms.length} / {progress.completedCases.length}
            </div>
            <div className="text-[10px] text-slate-500">
              of {ACADEMY_GLOSSARY.length} terms · {ACADEMY_CASE_STUDIES.length} cases
            </div>
          </div>
        </div>
      </div>

      {/* ============================ CURRICULUM TAB ============================ */}
      {tab === 'curriculum' && activeLesson && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          {/* Syllabus Sidebar */}
          <div className="xl:col-span-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 space-y-3 max-h-[780px] overflow-y-auto">
            <div className="relative">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={lessonQuery}
                onChange={(e) => setLessonQuery(e.target.value)}
                placeholder="Search lessons & topics..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
            </div>

            <div className="flex flex-wrap gap-1">
              {[0, 1, 2, 3, 4].map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setYearFilter(yr)}
                  className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                    yearFilter === yr
                      ? 'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {yr === 0 ? 'All Years' : `Year ${yr}`}
                </button>
              ))}
            </div>

            <div className="space-y-3">
              {visibleTracks.map((track) => (
                <div key={track.id} className="space-y-1">
                  <div className="px-1">
                    <div className="text-[10px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                      Year {track.year} · {track.level}
                    </div>
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{track.title}</div>
                  </div>
                  <div className="space-y-1">
                    {track.lessons.map((lesson) => {
                      const active = lesson.id === activeLesson.id;
                      const done = progress.completedLessons.includes(lesson.id);
                      const bm = progress.bookmarkedLessons.includes(lesson.id);
                      return (
                        <button
                          key={lesson.id}
                          type="button"
                          onClick={() => openLesson(lesson.id)}
                          className={`w-full text-left px-2.5 py-2 rounded-lg border text-xs transition-colors flex items-start gap-2 ${
                            active
                              ? 'border-blue-500 bg-blue-50/70 dark:bg-blue-950/40 text-blue-900 dark:text-blue-100'
                              : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/60 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <CheckCircle2
                            className={`w-4 h-4 shrink-0 mt-0.5 ${
                              done ? 'text-emerald-500' : 'text-slate-300 dark:text-slate-600'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="font-medium leading-snug">{lesson.title}</div>
                            <div className="text-[10px] text-slate-500 flex items-center gap-2 mt-0.5">
                              <span>{lesson.readMinutes} min</span>
                              <span>· {lesson.level}</span>
                              {bm && <Bookmark className="w-2.5 h-2.5 text-amber-500 fill-amber-500" />}
                            </div>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Lesson Reader */}
          <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-6">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
              <div className="space-y-1.5">
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  <span className="font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400">
                    Year {activeLesson.year} · {activeTrack?.title}
                  </span>
                  <span className="px-2 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-semibold">
                    {activeLesson.level}
                  </span>
                  <span className="text-slate-400">{activeLesson.readMinutes} min read</span>
                </div>
                <h3 className="text-xl font-display font-bold text-slate-900 dark:text-slate-100">
                  {activeLesson.title}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300">{activeLesson.summary}</p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  onClick={() => toggleBookmark(activeLesson.id)}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
                  title="Bookmark lesson"
                >
                  <Bookmark
                    className={`w-4 h-4 ${
                      progress.bookmarkedLessons.includes(activeLesson.id)
                        ? 'text-amber-500 fill-amber-500'
                        : 'text-slate-400'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => toggleLessonComplete(activeLesson.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                    progress.completedLessons.includes(activeLesson.id)
                      ? 'bg-emerald-600 text-white'
                      : 'border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-50 dark:hover:bg-emerald-950/40'
                  }`}
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  {progress.completedLessons.includes(activeLesson.id) ? 'Completed' : 'Mark Complete'}
                </button>
              </div>
            </div>

            {/* Learning Objectives */}
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500 mb-2">
                Learning Objectives
              </div>
              <ul className="space-y-1 text-xs text-slate-700 dark:text-slate-300">
                {activeLesson.objectives.map((o) => (
                  <li key={o} className="flex items-start gap-2">
                    <Sparkles className="w-3.5 h-3.5 text-blue-500 shrink-0 mt-0.5" />
                    <span>{o}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Content Sections */}
            <div className="space-y-5">
              {activeLesson.sections.map((sec) => (
                <div key={sec.heading} className="space-y-2.5">
                  <h4 className="text-base font-bold text-slate-900 dark:text-slate-100">{sec.heading}</h4>
                  {sec.body && <p className="text-sm leading-relaxed text-slate-700 dark:text-slate-300">{sec.body}</p>}
                  {sec.bullets && (
                    <ul className="space-y-1.5 text-sm text-slate-700 dark:text-slate-300 pl-4 list-disc">
                      {sec.bullets.map((b) => (
                        <li key={b}>{b}</li>
                      ))}
                    </ul>
                  )}
                  {sec.formula && (
                    <div className="rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50/70 dark:bg-blue-950/35 p-3.5">
                      <div className="text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:text-blue-300">
                        {sec.formula.label}
                      </div>
                      <div className="font-mono text-sm font-bold text-slate-900 dark:text-slate-100 mt-1">
                        {sec.formula.expression}
                      </div>
                      {sec.formula.note && (
                        <div className="text-xs text-blue-800/80 dark:text-blue-200/80 mt-1">{sec.formula.note}</div>
                      )}
                    </div>
                  )}
                  {sec.example && (
                    <div className="rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50/60 dark:bg-amber-950/25 p-3.5">
                      <div className="text-[11px] font-bold text-amber-800 dark:text-amber-300">{sec.example.title}</div>
                      <p className="text-xs text-slate-700 dark:text-slate-300 mt-1 leading-relaxed">{sec.example.detail}</p>
                    </div>
                  )}
                </div>
              ))}
            </div>

            {/* Do & Don't */}
            {activeLesson.doAndDont && (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/25 p-3.5 space-y-1.5">
                  <div className="font-bold text-emerald-700 dark:text-emerald-300 uppercase text-[11px]">Pro Discipline (DO)</div>
                  {activeLesson.doAndDont.do.map((d) => (
                    <div key={d} className="text-slate-700 dark:text-slate-300">✓ {d}</div>
                  ))}
                </div>
                <div className="rounded-lg border border-rose-200 dark:border-rose-900 bg-rose-50/50 dark:bg-rose-950/25 p-3.5 space-y-1.5">
                  <div className="font-bold text-rose-700 dark:text-rose-300 uppercase text-[11px]">Common Trap (DON&apos;T)</div>
                  {activeLesson.doAndDont.dont.map((d) => (
                    <div key={d} className="text-slate-700 dark:text-slate-300">✕ {d}</div>
                  ))}
                </div>
              </div>
            )}

            {/* Takeaways & Hands-On Exercise */}
            <div className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 space-y-2.5">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Key Takeaways</div>
              <ul className="space-y-1 text-xs font-medium text-slate-800 dark:text-slate-200">
                {activeLesson.takeaways.map((t) => (
                  <li key={t}>• {t}</li>
                ))}
              </ul>
              <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <p className="text-xs text-slate-600 dark:text-slate-300">
                  <span className="font-bold text-slate-900 dark:text-slate-100">Exercise: </span>
                  {activeLesson.exercisePrompt}
                </p>
                {activeLesson.relatedTool && onNavigateTab && (
                  <button
                    type="button"
                    onClick={() => onNavigateTab(activeLesson.relatedTool!.tabId)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold shrink-0"
                  >
                    Open {activeLesson.relatedTool.label}
                    <ExternalLink className="w-3 h-3" />
                  </button>
                )}
              </div>
            </div>

            {/* Interactive Lesson Quiz */}
            {activeLesson.quiz.length > 0 && (
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 space-y-4">
                <div className="flex items-center justify-between">
                  <h4 className="text-sm font-bold text-slate-900 dark:text-slate-100">Lesson Mastery Check</h4>
                  {progress.quizScores[activeLesson.id] && (
                    <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                      Best: {progress.quizScores[activeLesson.id].score}/{progress.quizScores[activeLesson.id].total}
                    </span>
                  )}
                </div>
                {activeLesson.quiz.map((q, idx) => (
                  <div key={q.id} className="space-y-2 text-xs">
                    <div className="font-semibold text-slate-800 dark:text-slate-200">
                      {idx + 1}. {q.question}
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {q.options.map((opt, optIdx) => {
                        const chosen = lessonAnswers[q.id] === optIdx;
                        const isRight = optIdx === q.correctIndex;
                        let style = 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800';
                        if (lessonQuizSubmitted) {
                          if (isRight) style = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200';
                          else if (chosen) style = 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200';
                        } else if (chosen) {
                          style = 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200';
                        }
                        return (
                          <button
                            key={opt}
                            type="button"
                            onClick={() => !lessonQuizSubmitted && setLessonAnswers((p) => ({ ...p, [q.id]: optIdx }))}
                            className={`text-left px-3 py-2 rounded-lg border transition-colors ${style}`}
                          >
                            {opt}
                          </button>
                        );
                      })}
                    </div>
                    {lessonQuizSubmitted && (
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 rounded p-2">
                        {q.explanation}
                      </div>
                    )}
                  </div>
                ))}
                <div className="flex gap-2">
                  {!lessonQuizSubmitted ? (
                    <button
                      type="button"
                      onClick={submitLessonQuiz}
                      className="px-4 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                    >
                      Check Answers
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        setLessonAnswers({});
                        setLessonQuizSubmitted(false);
                      }}
                      className="px-4 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                    >
                      Retry Quiz
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Prev / Next Footer */}
            <div className="flex justify-between pt-2 border-t border-slate-100 dark:border-slate-800">
              {prevLesson ? (
                <button
                  type="button"
                  onClick={() => openLesson(prevLesson.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-blue-600"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  {prevLesson.title}
                </button>
              ) : (
                <span />
              )}
              {nextLesson && (
                <button
                  type="button"
                  onClick={() => openLesson(nextLesson.id)}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline"
                >
                  {nextLesson.title}
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ============================ PRACTICE LAB TAB ============================ */}
      {tab === 'lab' && <AcademyPracticeLab />}

      {/* ============================ CASE STUDIES TAB ============================ */}
      {tab === 'cases' && activeCase && (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
          <div className="xl:col-span-4 space-y-2">
            {ACADEMY_CASE_STUDIES.map((cs) => {
              const active = cs.id === activeCase.id;
              const done = progress.completedCases.includes(cs.id);
              return (
                <button
                  key={cs.id}
                  type="button"
                  onClick={() => setSelectedCaseId(cs.id)}
                  className={`w-full text-left rounded-xl border p-3.5 transition-colors ${
                    active
                      ? 'border-blue-500 bg-blue-50/60 dark:bg-blue-950/35'
                      : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 hover:border-slate-300'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="text-xs font-bold text-slate-900 dark:text-slate-100">{cs.title}</div>
                    {done && <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />}
                  </div>
                  <div className="text-[10px] text-slate-500 mt-1">
                    Year {cs.year} · {cs.level} · {cs.domain} · {cs.estimatedMinutes}m
                  </div>
                </button>
              );
            })}
          </div>

          <div className="xl:col-span-8 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <div className="text-[11px] uppercase tracking-wider font-semibold text-blue-600 dark:text-blue-400">
                  Year {activeCase.year} · {activeCase.level} · {activeCase.domain}
                </div>
                <h3 className="text-lg font-display font-bold text-slate-900 dark:text-slate-100 mt-0.5">
                  {activeCase.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() =>
                  setProgress((prev) => ({
                    ...prev,
                    completedCases: prev.completedCases.includes(activeCase.id)
                      ? prev.completedCases.filter((x) => x !== activeCase.id)
                      : [...prev.completedCases, activeCase.id],
                  }))
                }
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold ${
                  progress.completedCases.includes(activeCase.id)
                    ? 'bg-emerald-600 text-white'
                    : 'border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                {progress.completedCases.includes(activeCase.id) ? 'Case Solved' : 'Mark Solved'}
              </button>
            </div>

            <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{activeCase.scenario}</p>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              {activeCase.dataPoints.map((dp) => (
                <div key={dp.label} className="rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-2.5 text-xs">
                  <div className="text-[10px] uppercase text-slate-500">{dp.label}</div>
                  <div className="font-mono font-semibold text-slate-900 dark:text-slate-100 mt-0.5">{dp.value}</div>
                </div>
              ))}
            </div>

            <div className="space-y-2">
              <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Case Questions</div>
              <ol className="list-decimal pl-5 space-y-1 text-sm text-slate-800 dark:text-slate-200">
                {activeCase.questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ol>
            </div>

            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1">
                Your Analysis Worksheet (saved automatically)
              </label>
              <textarea
                rows={4}
                value={progress.caseDrafts[activeCase.id] ?? ''}
                onChange={(e) =>
                  setProgress((prev) => ({
                    ...prev,
                    caseDrafts: { ...prev.caseDrafts, [activeCase.id]: e.target.value },
                  }))
                }
                placeholder="Write your calculations, thesis, and action decision here before revealing the expert solution..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  setRevealedCases((p) => ({ ...p, [activeCase.id]: !p[activeCase.id] }))
                }
                className="px-4 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-semibold"
              >
                {revealedCases[activeCase.id] ? 'Hide Model Answer' : 'Reveal Expert Model Answer'}
              </button>
              {activeCase.relatedTool && onNavigateTab && (
                <button
                  type="button"
                  onClick={() => onNavigateTab(activeCase.relatedTool!.tabId)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                >
                  Open {activeCase.relatedTool.label}
                  <ExternalLink className="w-3 h-3" />
                </button>
              )}
            </div>

            {revealedCases[activeCase.id] && (
              <div className="rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/50 dark:bg-emerald-950/30 p-4 space-y-2 text-xs">
                <div className="font-bold text-emerald-800 dark:text-emerald-300 uppercase text-[11px]">
                  Expert Solution Breakdown
                </div>
                {activeCase.modelAnswer.map((ans) => (
                  <p key={ans} className="text-slate-800 dark:text-slate-200 leading-relaxed">
                    • {ans}
                  </p>
                ))}
                <div className="pt-2 border-t border-emerald-200 dark:border-emerald-800 font-semibold text-emerald-800 dark:text-emerald-300">
                  Key Lesson: {activeCase.keyLesson}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ============================ GLOSSARY TAB ============================ */}
      {tab === 'glossary' && (
        <div className="space-y-3">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3 flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[200px]">
              <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
              <input
                value={termQuery}
                onChange={(e) => setTermQuery(e.target.value)}
                placeholder="Search 80+ finance, valuation, startup, audit & trading terms..."
                className="w-full pl-8 pr-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
              />
            </div>
            <select
              value={termCategory}
              onChange={(e) => setTermCategory(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            >
              {GLOSSARY_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              value={termLevel}
              onChange={(e) => setTermLevel(e.target.value)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-xs"
            >
              {['All', 'Beginner', 'Intermediate', 'Advanced', 'Pro'].map((lvl) => (
                <option key={lvl} value={lvl}>
                  {lvl}
                </option>
              ))}
            </select>
            <div className="flex items-center gap-1 bg-slate-100 dark:bg-slate-950 p-0.5 rounded-lg border border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setGlossaryMode('grid')}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                  glossaryMode === 'grid' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Grid
              </button>
              <button
                type="button"
                onClick={() => {
                  setGlossaryMode('flashcards');
                  setCardIndex(0);
                  setCardFlipped(false);
                }}
                className={`px-2.5 py-1 rounded text-[11px] font-semibold ${
                  glossaryMode === 'flashcards' ? 'bg-blue-600 text-white' : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Flashcards
              </button>
            </div>
            <span className="text-[11px] font-mono text-slate-500">
              {filteredTerms.length} terms · {progress.masteredTerms.length} mastered
            </span>
          </div>

          {glossaryMode === 'flashcards' && filteredTerms.length > 0 ? (() => {
            const safeIdx = Math.min(cardIndex, filteredTerms.length - 1);
            const card = filteredTerms[safeIdx];
            const mastered = progress.masteredTerms.includes(card.id);
            return (
              <div className="max-w-2xl mx-auto space-y-4">
                <button
                  type="button"
                  onClick={() => setCardFlipped((f) => !f)}
                  className="w-full min-h-[240px] rounded-2xl border-2 border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-8 text-center flex flex-col items-center justify-center gap-3 hover:border-blue-400 transition-colors shadow-sm"
                >
                  <div className="text-[10px] uppercase tracking-wider font-semibold text-blue-600 dark:text-blue-400">
                    {card.category} · {card.level} · Card {safeIdx + 1}/{filteredTerms.length}
                  </div>
                  {!cardFlipped ? (
                    <>
                      <div className="text-2xl font-display font-bold text-slate-900 dark:text-slate-100">
                        {card.term}
                      </div>
                      <div className="inline-flex items-center gap-1.5 text-xs text-slate-400">
                        <RotateCw className="w-3.5 h-3.5" />
                        Click card to reveal definition, formula &amp; example
                      </div>
                    </>
                  ) : (
                    <div className="space-y-3 text-center">
                      <div className="text-sm font-bold text-slate-500">{card.term}</div>
                      <p className="text-base text-slate-800 dark:text-slate-100 leading-relaxed">
                        {card.definition}
                      </p>
                      {card.formula && (
                        <div className="inline-block font-mono text-xs bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800 rounded px-3 py-1.5 text-blue-700 dark:text-blue-300">
                          {card.formula}
                        </div>
                      )}
                      {card.example && (
                        <div className="text-xs text-slate-500 italic">Ex: {card.example}</div>
                      )}
                    </div>
                  )}
                </button>

                <div className="flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setCardFlipped(false);
                      setCardIndex((safeIdx - 1 + filteredTerms.length) % filteredTerms.length);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" /> Prev
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleMasteredTerm(card.id)}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-semibold ${
                      mastered
                        ? 'bg-emerald-600 text-white'
                        : 'border border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    }`}
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    {mastered ? 'Mastered' : 'Mark Mastered'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCardFlipped(false);
                      setCardIndex(Math.floor(Math.random() * filteredTerms.length));
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
                  >
                    <Shuffle className="w-3.5 h-3.5" /> Random
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setCardFlipped(false);
                      setCardIndex((safeIdx + 1) % filteredTerms.length);
                    }}
                    className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                  >
                    Next <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })() : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
              {filteredTerms.map((t) => {
                const mastered = progress.masteredTerms.includes(t.id);
                return (
                  <div
                    key={t.id}
                    className={`rounded-xl border p-4 space-y-2 transition-colors ${
                      mastered
                        ? 'border-emerald-300 dark:border-emerald-900 bg-emerald-50/40 dark:bg-emerald-950/20'
                        : 'border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-slate-100">{t.term}</div>
                        <div className="text-[10px] text-slate-500">
                          {t.category} · {t.level}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => toggleMasteredTerm(t.id)}
                        title="Mark term mastered"
                        className={`p-1 rounded ${mastered ? 'text-emerald-600' : 'text-slate-300 hover:text-emerald-500'}`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                      </button>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">{t.definition}</p>
                    {t.formula && (
                      <div className="font-mono text-[11px] bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded px-2 py-1 text-blue-700 dark:text-blue-300">
                        {t.formula}
                      </div>
                    )}
                    {t.example && <div className="text-[11px] text-slate-500 italic">Ex: {t.example}</div>}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ============================ MASTERY EXAM TAB ============================ */}
      {tab === 'exam' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-4">
            <div>
              <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                4-Year Comprehensive Mastery Exam ({ALL_EXAM_QUESTIONS.length} Questions)
              </h3>
              <p className="text-xs text-slate-500">
                Tests Patience, Accounting, Corporate Finance, Valuation, Startups, Audit, Risk, Technical Trends, Smart Money &amp; Trading Systems.
              </p>
            </div>
            {progress.masteryExamBest && (
              <div className="px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900 text-xs font-mono font-bold text-blue-700 dark:text-blue-300">
                Best Score: {progress.masteryExamBest.score}/{progress.masteryExamBest.total} (
                {Math.round((progress.masteryExamBest.score / Math.max(1, progress.masteryExamBest.total)) * 100)}%)
              </div>
            )}
          </div>

          {examSubmitted && (
            <div className={`rounded-xl border p-4 text-sm font-semibold ${
              examScore / ALL_EXAM_QUESTIONS.length >= 0.8
                ? 'border-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-800 dark:text-emerald-200'
                : 'border-amber-300 bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200'
            }`}>
              Result: {examScore} / {ALL_EXAM_QUESTIONS.length} (
              {Math.round((examScore / Math.max(1, ALL_EXAM_QUESTIONS.length)) * 100)}%) —{' '}
              {examScore / ALL_EXAM_QUESTIONS.length >= 0.8
                ? 'World-Class Mastery Passed! Review any missed explanations below.'
                : 'Good progress! Review the missed explanations below and revisit those lessons.'}
            </div>
          )}

          <div className="space-y-4">
            {ALL_EXAM_QUESTIONS.map((q, idx) => (
              <div key={q.id} className="rounded-lg border border-slate-200 dark:border-slate-800 p-4 space-y-2 text-xs">
                <div className="text-[10px] uppercase text-slate-400">
                  Year {q.year} · {q.lessonTitle}
                </div>
                <div className="font-semibold text-slate-900 dark:text-slate-100">
                  {idx + 1}. {q.question}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                  {q.options.map((opt, optIdx) => {
                    const chosen = examAnswers[q.id] === optIdx;
                    const isRight = optIdx === q.correctIndex;
                    let cls = 'border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800';
                    if (examSubmitted) {
                      if (isRight) cls = 'border-emerald-500 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-800 dark:text-emerald-200';
                      else if (chosen) cls = 'border-rose-500 bg-rose-50 dark:bg-rose-950/50 text-rose-800 dark:text-rose-200';
                    } else if (chosen) {
                      cls = 'border-blue-500 bg-blue-50 dark:bg-blue-950/40 text-blue-800 dark:text-blue-200';
                    }
                    return (
                      <button
                        key={opt}
                        type="button"
                        onClick={() => !examSubmitted && setExamAnswers((p) => ({ ...p, [q.id]: optIdx }))}
                        className={`text-left px-3 py-2 rounded-lg border ${cls}`}
                      >
                        {opt}
                      </button>
                    );
                  })}
                </div>
                {examSubmitted && (
                  <div className="text-[11px] text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-slate-950 p-2 rounded">
                    {q.explanation}
                  </div>
                )}
              </div>
            ))}
          </div>

          <div className="flex gap-2">
            {!examSubmitted ? (
              <button
                type="button"
                onClick={handleSubmitExam}
                className="px-5 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
              >
                Submit Mastery Exam
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setExamAnswers({});
                  setExamSubmitted(false);
                }}
                className="px-5 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold"
              >
                Retake Exam
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
