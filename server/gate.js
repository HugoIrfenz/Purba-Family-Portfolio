const crypto = require('crypto');
const { parseCookies, appendCookie } = require('./http');
const { serviceClient } = require('./supabase');
const { hashToken, fail } = require('./core');
const { checkGateAnswer } = require('./gate-utils');

const COOKIE = 'purba_gate';
const SESSION_HOURS = 12;

function gateCookieOptions() {
  const secure = (process.env.PUBLIC_APP_URL || '').startsWith('https:') || process.env.VERCEL === '1';
  return { httpOnly: true, sameSite: 'lax', secure, path: '/', maxAge: SESSION_HOURS * 3600 };
}

async function hasGateSession(req) {
  const token = parseCookies(req)[COOKIE];
  if (!token) return false;
  const { data, error } = await serviceClient().from('gate_sessions')
    .select('token_hash,expires_at').eq('token_hash', hashToken(token)).gt('expires_at', new Date().toISOString()).maybeSingle();
  if (error) throw error;
  return !!data;
}

async function createGateSession(res) {
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + SESSION_HOURS * 3600 * 1000).toISOString();
  const { error } = await serviceClient().from('gate_sessions').insert({ token_hash: hashToken(token), expires_at: expires });
  if (error) throw error;
  appendCookie(res, COOKIE, token, gateCookieOptions());
}

function clearGateSession(res) {
  appendCookie(res, COOKIE, '', Object.assign(gateCookieOptions(), { maxAge: 0 }));
}

async function startChallenge() {
  const service = serviceClient();
  const { data: questions, error } = await service.from('gate_questions').select('id,prompt,position').eq('active', true).order('position');
  if (error) throw error;
  const required = 3;
  if (!questions || questions.length < required) fail(503, 'Konfigurasi gate tidak lengkap', 'CONFIG');
  const pool = questions.slice();
  const picked = [];
  for (let i = 0; i < required; i++) {
    const index = crypto.randomInt(pool.length);
    picked.push(pool.splice(index, 1)[0]);
  }
  const expires = new Date(Date.now() + 10 * 60 * 1000).toISOString();
  const { data: challenge, error: insertError } = await service.from('gate_challenges').insert({
    question_ids: picked.map((q) => q.id), expires_at: expires,
  }).select('id,question_ids,current_index,attempts,expires_at').single();
  if (insertError) throw insertError;
  return {
    challengeId: challenge.id,
    questions: picked.map((q) => ({ id: q.id, q: q.prompt })),
    requiredCorrect: required,
    expiresAt: challenge.expires_at,
  };
}

async function answerChallenge(body) {
  const service = serviceClient();
  const challengeId = typeof body.challengeId === 'string' ? body.challengeId : '';
  const questionId = typeof body.questionId === 'string' ? body.questionId : '';
  const answer = typeof body.answer === 'string' ? body.answer : '';
  if (!challengeId || !questionId) fail(400, 'Challenge tidak valid', 'VALIDATION');
  const { data: challenge, error } = await service.from('gate_challenges').select('*').eq('id', challengeId).maybeSingle();
  if (error) throw error;
  if (!challenge || challenge.completed || new Date(challenge.expires_at).getTime() <= Date.now()) {
    fail(410, 'Sesi pertanyaan kedaluwarsa. Mulai lagi.', 'CHALLENGE_EXPIRED');
  }
  if (challenge.attempts >= 12) fail(429, 'Terlalu banyak percobaan. Mulai lagi nanti.', 'RATE_LIMIT');
  const ids = Array.isArray(challenge.question_ids) ? challenge.question_ids : [];
  const currentId = ids[challenge.current_index];
  if (!currentId || currentId !== questionId) fail(409, 'Urutan pertanyaan tidak valid', 'CHALLENGE_STATE');
  const { data: question, error: qError } = await service.from('gate_questions').select('id,prompt,answers').eq('id', currentId).eq('active', true).maybeSingle();
  if (qError) throw qError;
  if (!question) fail(410, 'Pertanyaan tidak lagi aktif', 'CHALLENGE_EXPIRED');
  const correct = checkGateAnswer({ answers: question.answers }, answer);
  const nextIndex = challenge.current_index + (correct ? 1 : 0);
  const completed = correct && nextIndex >= ids.length;
  const { data: updated, error: updateError } = await service.from('gate_challenges').update({
    current_index: nextIndex,
    attempts: challenge.attempts + 1,
    completed,
  }).eq('id', challenge.id).eq('current_index', challenge.current_index).eq('attempts', challenge.attempts).select('id');
  if (updateError) throw updateError;
  if (!updated || !updated.length) fail(409, 'Jawaban diproses bersamaan. Coba lagi.', 'CHALLENGE_STATE');
  return { correct, completed, nextIndex, attemptsLeft: Math.max(0, 12 - challenge.attempts - 1) };
}

module.exports = { COOKIE, hasGateSession, createGateSession, clearGateSession, startChallenge, answerChallenge };
