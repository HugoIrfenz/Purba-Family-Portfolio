function normalizeGateAnswer(s) {
  return (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

// Server-only copy of the deliberately small, documented answer matcher.
// Questions and accepted answers remain in Supabase, never in this file.
function checkGateAnswer(question, answer) {
  const a = normalizeGateAnswer(answer);
  if (!a || (a.length < 3 && !/^\d+$/.test(a))) return false;
  return (question.answers || []).some((candidate) => {
    const n = normalizeGateAnswer(candidate);
    return n && (a === n || a.indexOf(n) !== -1);
  });
}

module.exports = { normalizeGateAnswer, checkGateAnswer };
