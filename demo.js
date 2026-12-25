/* A small hand-written example so you can try the app before importing anything. */
'use strict';
window.DEMO = {
  id: 'demo', fileName: 'Example', created: 0, progress: {},
  title: 'How to learn and remember', emoji: '🧠', language: 'English', engine: 'Built-in example', cost: 0,
  summary: 'Memory gets stronger when you pull information out of it, not when you read it again. Spacing those efforts over days makes them last.',
  takeaways: ['Test yourself instead of re-reading.', 'Space your reviews over days.', 'Sleep helps memories settle.'],
  mindmap: { center: 'Learning that lasts', branches: [
    { label: 'Retrieval', children: [{ label: 'Flashcards', children: ['Answer before flipping'] }, { label: 'Quizzes', children: ['Feedback matters'] }] },
    { label: 'Spacing', children: [{ label: 'Growing gaps', children: ['1 day', '3 days', '1 week'] }] },
    { label: 'Sleep', children: [{ label: 'Consolidation', children: ['Avoid cramming'] }] },
  ] },
  fiches: [
    { title: 'Retrieval practice', emoji: '🎯', essence: 'Remembering something on purpose makes it easier to remember later.',
      key_points: ['Close the document, then recall', 'Effort is useful', 'Check the answer afterwards'],
      explanation: 'Re-reading feels easy, so we think we know the material. Trying to recall it shows what we really know.',
      going_further: 'In a well-known 2006 experiment, students who took recall tests remembered more a week later than students who only re-read.',
      example: 'After a training slide on a process, write the steps from memory, then compare.', remember: 'Recall, then check.', source_ids: [1] },
    { title: 'Spaced repetition', emoji: '📆', essence: 'Several short reviews spread out beat one long session.',
      key_points: ['Review just before you forget', 'Lengthen the gap after each success', 'Restart the gap after a miss'],
      explanation: 'The app uses this idea: a card you know comes back later and later.',
      going_further: 'The forgetting curve was first measured by Hermann Ebbinghaus in 1885.',
      example: 'Review today, tomorrow, in three days, then next week.', remember: 'Little and often.', source_ids: [], diagram: { kind: 'flow', title: 'Growing gaps between reviews', items: [{ label: 'Today', detail: 'Learn it' }, { label: 'Tomorrow', detail: 'First recall' }, { label: 'Day 3', detail: 'Second recall' }, { label: 'Week 1', detail: 'It sticks' }] } },
  ],
  sources: [{ id: 1, title: 'Roediger & Karpicke (2006), Test-enhanced learning, Psychological Science', url: 'https://doi.org/10.1111/j.1467-9280.2006.01693.x' }],
  flashcards: [
    { question: 'What beats re-reading for long-term memory?', answer: 'Retrieval practice: recalling from memory.', topic: 'Retrieval' },
    { question: 'What do you do with the gap after a successful review?', answer: 'Make it longer.', topic: 'Spacing' },
    { question: 'Who first measured the forgetting curve?', answer: 'Hermann Ebbinghaus, 1885.', topic: 'Spacing' },
  ],
  quiz: [
    { question: 'Which study habit helps most a week later?', choices: ['Highlighting', 'Testing yourself', 'Re-reading twice', 'Copying slides'], correct_index: 1, why: 'Recall strengthens the memory itself.' },
    { question: 'When should a missed card come back?', choices: ['Soon', 'In a month', 'Never', 'Next year'], correct_index: 0, why: 'A miss means the gap was too long.' },
  ],
};
