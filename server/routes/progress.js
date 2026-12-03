const express = require('express');
const router = express.Router();
const LessonProgress = require('../models/LessonProgress');
const User = require('../models/User');
const authMiddleware = require('../middleware/authMiddleware');

// A lesson counts as complete at 70% or more
const PASS_MARK = 0.7;

function hasPassed(attempt) {
    return attempt.score / attempt.totalQuestions >= PASS_MARK;
}

// Calendar day as 'YYYY-MM-DD'. Uses the day sent by the browser when valid,
// so streaks follow the user's clock instead of the server's
function toDay(value) {
    if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
    return new Date().toISOString().slice(0, 10);
}

function addDays(day, amount) {
    const date = new Date(`${day}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + amount);
    return date.toISOString().slice(0, 10);
}

function dayOf(date) {
    return date ? new Date(date).toISOString().slice(0, 10) : null;
}

// Highest-scoring attempt for each lesson
function bestAttempts(attempts) {
    const best = {};
    attempts.forEach(a => {
        const key = `${a.language}-${a.lessonId}`;
        if (!best[key] || a.score > best[key].score) best[key] = a;
    });
    return Object.values(best);
}

// Save lesson completion
router.post('/complete', authMiddleware, async (req, res) => {
    try {
        const { lessonId, language, score, totalQuestions, localDate } = req.body;

        if (!lessonId || !language || score === undefined || !totalQuestions) {
            return res.status(400).json({ error: 'Missing required fields' });
        }

        if (!Number.isInteger(score) || !Number.isInteger(totalQuestions) || score < 0 || score > totalQuestions) {
            return res.status(400).json({ error: 'Invalid score' });
        }

        const today = toDay(localDate);
        const previous = await LessonProgress.find({ userId: req.user._id, language, lessonId });
        const bestBefore = previous.reduce((best, p) => Math.max(best, p.score), 0);

        // Replays only earn points for beating your best score
        const points = Math.max(0, score - bestBefore) * 10;
        const perfect = score === totalQuestions;
        const passed = hasPassed({ score, totalQuestions });

        const progress = new LessonProgress({
            userId: req.user._id,
            lessonId,
            language,
            score,
            totalQuestions,
            points,
            perfect,
            completedAt: new Date(),
            localDate: today
        });
        await progress.save();

        // Update user stats
        const lastActive = dayOf(req.user.lastActiveDate);
        const yesterday = addDays(today, -1);

        let newStreak = req.user.streakCount || 0;
        if (lastActive === today) {
            // Already active today, no change
        } else if (lastActive === yesterday) {
            newStreak += 1;
        } else {
            newStreak = 1;
        }

        req.user.streakCount = newStreak;
        req.user.lastActiveDate = new Date(`${today}T00:00:00Z`);
        req.user.totalPoints = (req.user.totalPoints || 0) + points;
        const allAttempts = await LessonProgress.find({ userId: req.user._id });
        req.user.lessonsCompleted = bestAttempts(allAttempts).filter(hasPassed).length;
        await req.user.save();

        res.json({
            message: 'Progress saved',
            points,
            perfect,
            passed,
            streak: newStreak,
            totalPoints: req.user.totalPoints
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: 'Something went wrong' });
    }
});

// Get all progress for the current user
router.get('/', authMiddleware, async (req, res) => {
    try {
        const { language } = req.query;
        const filter = { userId: req.user._id };
        if (language) filter.language = language;

        const progress = await LessonProgress.find(filter).sort({ completedAt: -1 });

        // Build completed lessons map (best score per lesson, passed lessons only)
        const lessonMap = {};
        bestAttempts(progress).filter(hasPassed).forEach(p => {
            lessonMap[p.lessonId] = {
                lessonId: p.lessonId,
                score: p.score,
                totalQuestions: p.totalQuestions,
                perfect: p.perfect,
                completedAt: p.completedAt
            };
        });

        res.json({
            completedLessons: lessonMap,
            totalAttempts: progress.length
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: 'Something went wrong' });
    }
});

// Get full stats for progress page
router.get('/stats', authMiddleware, async (req, res) => {
    try {
        const allProgress = await LessonProgress.find({ userId: req.user._id }).sort({ completedAt: -1 });
        const today = toDay(req.query.today);
        const best = bestAttempts(allProgress);

        // Total lessons completed (unique, passed)
        const lessonsCompleted = best.filter(hasPassed).length;

        // Total points (best score per lesson, so replays can't farm points)
        const totalPoints = best.reduce((sum, p) => sum + p.score * 10, 0);

        // Words learned (unique lessons * 5 words approx)
        const wordsLearned = lessonsCompleted * 5;

        // Recent lessons (last 5)
        const recent = allProgress.slice(0, 5).map(p => ({
            lessonId: p.lessonId,
            language: p.language,
            score: p.score,
            totalQuestions: p.totalQuestions,
            perfect: p.perfect,
            completedAt: p.completedAt
        }));

        // Weekly activity (lessons per day this week, on the user's calendar)
        const dayOfWeek = new Date(`${today}T00:00:00Z`).getUTCDay(); // 0=Sun, 1=Mon, ...
        const monday = addDays(today, dayOfWeek === 0 ? -6 : 1 - dayOfWeek);

        const weekDays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
        const weeklyActivity = weekDays.map((day, i) => {
            const date = addDays(monday, i);
            const dayLessons = allProgress.filter(p => (p.localDate || dayOf(p.completedAt)) === date);

            return {
                day,
                active: dayLessons.length > 0,
                count: dayLessons.length
            };
        });

        // Streak only counts if the last lesson was today or yesterday
        const lastActive = dayOf(req.user.lastActiveDate);
        const streakAlive = lastActive === today || lastActive === addDays(today, -1);
        const streak = streakAlive ? (req.user.streakCount || 0) : 0;

        // Milestones
        const milestones = [
            { label: 'First Lesson', icon: '🎯', desc: 'Complete your first lesson', achieved: lessonsCompleted >= 1, progress: Math.min(lessonsCompleted, 1), target: 1 },
            { label: '3 Day Streak', icon: '🔥', desc: 'Study 3 days in a row', achieved: streak >= 3, progress: Math.min(streak, 3), target: 3 },
            { label: '10 Lessons Done', icon: '📚', desc: 'Complete 10 lessons total', achieved: lessonsCompleted >= 10, progress: Math.min(lessonsCompleted, 10), target: 10 },
            { label: '7 Day Streak', icon: '⚡', desc: 'Study every day for a week', achieved: streak >= 7, progress: Math.min(streak, 7), target: 7 },
            { label: 'First 100 Words', icon: '💬', desc: 'Learn 100 vocabulary words', achieved: wordsLearned >= 100, progress: Math.min(wordsLearned, 100), target: 100 },
        ];

        res.json({
            lessonsCompleted,
            totalPoints,
            wordsLearned,
            streak,
            recent,
            weeklyActivity,
            milestones
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: 'Something went wrong' });
    }
});

module.exports = router;