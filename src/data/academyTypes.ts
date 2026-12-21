export type AcademyLevel = 'Beginner' | 'Intermediate' | 'Advanced' | 'Pro';

export type AcademyYear = 1 | 2 | 3 | 4;

export interface AcademyQuizQuestion {
  id: string;
  question: string;
  options: string[];
  correctIndex: number;
  explanation: string;
}

export interface AcademyLessonSection {
  heading: string;
  body?: string;
  bullets?: string[];
  formula?: {
    label: string;
    expression: string;
    note?: string;
  };
  example?: {
    title: string;
    detail: string;
  };
}

export interface AcademyLesson {
  id: string;
  trackId: string;
  year: AcademyYear;
  level: AcademyLevel;
  title: string;
  readMinutes: number;
  summary: string;
  objectives: string[];
  sections: AcademyLessonSection[];
  doAndDont?: {
    do: string[];
    dont: string[];
  };
  takeaways: string[];
  exercisePrompt: string;
  relatedTool?: {
    label: string;
    tabId: string;
  };
  quiz: AcademyQuizQuestion[];
}

export interface AcademyTrack {
  id: string;
  year: AcademyYear;
  yearTitle: string;
  title: string;
  subtitle: string;
  level: AcademyLevel;
  color: string;
  lessons: AcademyLesson[];
}

export interface AcademyTerm {
  id: string;
  term: string;
  category:
    | 'Investing'
    | 'Accounting'
    | 'Corporate Finance'
    | 'Valuation'
    | 'Startup & Business'
    | 'Audit & Forensics'
    | 'Risk & Portfolio'
    | 'Trading & TA'
    | 'NEPSE & Microstructure';
  level: AcademyLevel;
  definition: string;
  formula?: string;
  example?: string;
}

export interface AcademyCaseStudy {
  id: string;
  title: string;
  domain: string;
  year: AcademyYear;
  level: AcademyLevel;
  estimatedMinutes: number;
  scenario: string;
  dataPoints: Array<{ label: string; value: string }>;
  questions: string[];
  modelAnswer: string[];
  keyLesson: string;
  relatedTool?: {
    label: string;
    tabId: string;
  };
}

export interface AcademyProgress {
  completedLessons: string[];
  bookmarkedLessons: string[];
  masteredTerms: string[];
  quizScores: Record<string, { score: number; total: number; passed: boolean; takenAt: string }>;
  caseDrafts: Record<string, string>;
  completedCases: string[];
  masteryExamBest: { score: number; total: number; takenAt: string } | null;
}

export const EMPTY_ACADEMY_PROGRESS: AcademyProgress = {
  completedLessons: [],
  bookmarkedLessons: [],
  masteredTerms: [],
  quizScores: {},
  caseDrafts: {},
  completedCases: [],
  masteryExamBest: null,
};
