const express = require('express');
const router = express.Router();
const WordVocabItem = require('../models/WordVocabItem');
const SentenceItem = require('../models/Sentence');
const authMiddleware = require('../middleware/authMiddleware');

// Get words by language 
// Filter by difficulty optional
router.get('/words', authMiddleware, async (req, res) => {
    try {
        const { language, difficulty } = req.query;

        if (!language) {
            return res.status(400).json({ error: 'Language query param required' });
        }

        const filter = { language };
        if (difficulty) filter.difficulty = difficulty;

        const words = await WordVocabItem.find(filter);
        res.json({ words });
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: 'Something went wrong' });
    }
});

// Get sentences by language
// Filter by difficulty optional
router.get('/sentences', authMiddleware, async (req, res) => {
    try {
        const { language, difficulty } = req.query;

        if (!language) {
            return res.status(400).json({ error: 'Language query param required' });
        }

        const filter = { language };
        if (difficulty) filter.difficulty = difficulty;

        const sentences = await SentenceItem.find(filter);
        res.json({ sentences });
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: 'Something went wrong' });
    }
});

const LESSON_SIZE = 5;
const DIFFICULTY_ORDER = ['beginner', 'intermediate', 'advanced'];

// Splits a language's sentences into fixed lessons named like 'beginner-1'
async function buildLessons(language) {
    const sentences = await SentenceItem.find({ language }).sort({ order: 1, _id: 1 });
    const lessons = [];

    DIFFICULTY_ORDER.forEach(difficulty => {
        const pool = sentences.filter(s => s.difficulty === difficulty);
        for (let i = 0; i < pool.length; i += LESSON_SIZE) {
            const number = i / LESSON_SIZE + 1;
            lessons.push({
                id: `${difficulty}-${number}`,
                title: `${difficulty.charAt(0).toUpperCase() + difficulty.slice(1)} - Lesson ${number}`,
                difficulty,
                sentences: pool.slice(i, i + LESSON_SIZE)
            });
        }
    });

    return lessons;
}

// Get the lesson list for a language (without sentences)
router.get('/lessons', authMiddleware, async (req, res) => {
    try {
        const { language } = req.query;

        if (!language) {
            return res.status(400).json({ error: 'Language query param required' });
        }

        const lessons = await buildLessons(language);
        res.json({
            lessons: lessons.map(({ sentences, ...lesson }) => ({ ...lesson, sentenceCount: sentences.length }))
        });
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: 'Something went wrong' });
    }
});

// Get one lesson with its sentences, so lesson links and refreshes work
router.get('/lessons/:lessonId', authMiddleware, async (req, res) => {
    try {
        const { language } = req.query;

        if (!language) {
            return res.status(400).json({ error: 'Language query param required' });
        }

        const lessons = await buildLessons(language);
        const lesson = lessons.find(l => l.id === req.params.lessonId);

        if (!lesson) {
            return res.status(404).json({ error: 'Lesson not found' });
        }

        res.json({ lesson });
    } catch (error) {
        console.log(error);
        res.status(500).json({ error: 'Something went wrong' });
    }
});

module.exports = router;