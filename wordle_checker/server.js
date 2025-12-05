require('dotenv').config();
const express = require('express');
const axios = require('axios');
const cors = require('cors');
const path = require('path');
const mongoose = require('mongoose'); // IMPORT MONGOOSE
const checkWord = require('check-word'); 

const app = express();
app.use(cors());
app.use(express.json());

// 1. CONNECT TO MONGODB
// This expects an environment variable named MONGODB_URI
mongoose.connect(process.env.MONGODB_URI)
  .then(() => console.log('Connected to MongoDB Atlas ✅'))
  .catch(err => console.error('MongoDB connection error:', err));

// 2. DEFINE THE SCHEMA
// This replaces the words.json file structure
const wordSchema = new mongoose.Schema({
    date: { type: String, required: true, unique: true }, // Format: YYYY-MM-DD
    word: { type: String, required: true }
});

const Word = mongoose.model('Word', wordSchema);

// 3. DICTIONARY SETUP
const wordsDictionary = checkWord('en');
app.use(express.static(path.join(__dirname, 'public'))); 

// --- HELPER: FETCH FROM PERPLEXITY ---
const fetchWordleForDate = async (targetDate) => {
    console.log(`Fetching Wordle for ${targetDate}...`);
    try {
        const response = await axios.post('https://api.perplexity.ai/chat/completions', {
            model: 'sonar-pro', 
            messages: [
                {
                    role: 'system',
                    content: 'Return ONLY the 5-letter word as the answer. Output strictly the word in UPPERCASE.'
                },
                {
                    role: 'user',
                    content: `What was the answer to the official NYT Wordle for ${targetDate}?`
                }
            ]
        }, {
            headers: {
                'Authorization': `Bearer ${process.env.PERPLEXITY_API_KEY}`,
                'Content-Type': 'application/json'
            }
        });

        const content = response.data.choices[0].message.content.trim();
        const cleanWord = content.replace(/[^A-Z]/g, '').slice(0, 5);

        if (cleanWord.length === 5) {
            // Save to MongoDB instead of file
            // upsert: true means "create if doesn't exist, update if it does"
            await Word.findOneAndUpdate(
                { date: targetDate },
                { word: cleanWord },
                { upsert: true, new: true }
            );
            console.log(`Saved to DB: ${cleanWord} for ${targetDate}`);
        }
    } catch (error) {
        console.error("Perplexity API Error:", error.message);
    }
};

const getYesterdayDate = () => {
    const date = new Date();
    date.setDate(date.getDate() - 1);
    return date.toISOString().split('T')[0];
};

// --- API ENDPOINTS ---

app.get('/check', async (req, res) => {
    const queryWord = req.query.word?.toUpperCase();
    
    // --- LAZY UPDATE LOGIC ---
    const yesterday = getYesterdayDate();
    
    // Check DB for yesterday's entry
    const yesterdayEntry = await Word.findOne({ date: yesterday });
    
    if (!yesterdayEntry) {
        console.log(`No entry for yesterday (${yesterday}). Fetching...`);
        await fetchWordleForDate(yesterday);
    }
    // -------------------------

    if (!queryWord || queryWord.length !== 5) {
        return res.status(400).json({ error: "Invalid word." });
    }

    // Dictionary Check
    if (!wordsDictionary.check(queryWord.toLowerCase())) {
        return res.json({ 
            used: false, 
            isValid: false, 
            message: `"${queryWord}" is not a valid English word.` 
        });
    }

    // Check MongoDB for the word
    const found = await Word.findOne({ word: queryWord });

    if (found) {
        res.json({ 
            used: true, 
            isValid: true,
            date: found.date, 
            message: `Yes! "${queryWord}" has appeared in Wordle.` 
        });
    } else {
        res.json({ 
            used: false, 
            isValid: true,
            message: `No, "${queryWord}" has not appeared yet.` 
        });
    }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
});