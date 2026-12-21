import test from 'node:test';
import assert from 'node:assert/strict';
import { ACADEMY_TRACKS_YEAR_1_2 } from '../src/data/academyCurriculumA';
import { ACADEMY_TRACKS_YEAR_3_4 } from '../src/data/academyCurriculumB';
import { ACADEMY_CASE_STUDIES, ACADEMY_GLOSSARY } from '../src/data/academyGlossaryAndCases';

test('4-Year Academy curriculum has unique IDs, valid quizzes, all 4 years, rich glossary & cases', () => {
  const tracks = [...ACADEMY_TRACKS_YEAR_1_2, ...ACADEMY_TRACKS_YEAR_3_4];
  const years = new Set(tracks.map((t) => t.year));
  assert.deepEqual([...years].sort(), [1, 2, 3, 4]);
  assert.ok(tracks.length >= 10);

  const lessonIds = new Set<string>();
  const quizIds = new Set<string>();

  for (const track of tracks) {
    assert.ok(track.lessons.length > 0, `track ${track.id} must have lessons`);
    for (const lesson of track.lessons) {
      assert.ok(!lessonIds.has(lesson.id), `duplicate lesson id ${lesson.id}`);
      lessonIds.add(lesson.id);
      assert.ok(lesson.sections.length > 0, `lesson ${lesson.id} must have sections`);
      assert.ok(lesson.quiz.length > 0, `lesson ${lesson.id} must have quiz questions`);
      for (const q of lesson.quiz) {
        assert.ok(!quizIds.has(q.id), `duplicate quiz id ${q.id}`);
        quizIds.add(q.id);
        assert.ok(q.correctIndex >= 0 && q.correctIndex < q.options.length);
        assert.ok(q.explanation.length > 5);
      }
    }
  }

  const termIds = new Set<string>();
  assert.ok(ACADEMY_GLOSSARY.length >= 60, `expected >= 60 terms, got ${ACADEMY_GLOSSARY.length}`);
  for (const term of ACADEMY_GLOSSARY) {
    assert.ok(!termIds.has(term.id), `duplicate term id ${term.id}`);
    termIds.add(term.id);
    assert.ok(term.definition.length > 10);
  }

  const caseIds = new Set<string>();
  assert.ok(ACADEMY_CASE_STUDIES.length >= 8);
  for (const cs of ACADEMY_CASE_STUDIES) {
    assert.ok(!caseIds.has(cs.id), `duplicate case id ${cs.id}`);
    caseIds.add(cs.id);
    assert.ok(cs.questions.length > 0 && cs.modelAnswer.length > 0);
  }
});
