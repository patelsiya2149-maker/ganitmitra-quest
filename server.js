// server.ts
import express from "express";
import path from "path";
import { fileURLToPath } from "url";
import fs from "fs";
import dotenv from "dotenv";
import { GoogleGenAI } from "@google/genai";
dotenv.config();
var __filename = fileURLToPath(import.meta.url);
var __dirname = path.dirname(__filename);
var app = express();
var PORT = Number(process.env.PORT) || 3e3;
app.use(express.json({ limit: "15mb" }));
var ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || "FALLBACK_KEY",
  httpOptions: {
    headers: {
      "User-Agent": "aistudio-build"
    }
  }
});
var DATA_FILE = path.join(__dirname, "students_data.json");
var INITIAL_STUDENTS = [];
function loadStudents() {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const data = fs.readFileSync(DATA_FILE, "utf-8");
      return JSON.parse(data);
    }
  } catch (err) {
    console.error("Failed reading students_data.json", err);
  }
  return [...INITIAL_STUDENTS];
}
function saveStudents(students) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(students, null, 2), "utf-8");
  } catch (err) {
    console.error("Failed writing students_data.json", err);
  }
}
var studentsCache = loadStudents();
app.get("/api/students", (req, res) => {
  res.json(studentsCache);
});
function mergeScores(baseScores, newScores) {
  const merged = { ...baseScores };
  const worlds = ["numeracy", "addition", "subtraction", "multiplication", "division"];
  worlds.forEach((w) => {
    const b = baseScores?.[w] || { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 };
    const n = newScores?.[w] || { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 };
    merged[w] = {
      stars: Math.max(b.stars || 0, n.stars || 0),
      bestScore: Math.max(b.bestScore || 0, n.bestScore || 0),
      gamesPlayed: Math.max(b.gamesPlayed || 0, n.gamesPlayed || 0),
      accuracy: Math.max(b.accuracy || 0, n.accuracy || 0)
    };
  });
  return merged;
}
app.post("/api/students/login", (req, res) => {
  const { name, rollNo, standard, language, avatar, existingData } = req.body;
  if (!name || !rollNo || !standard) {
    return res.status(400).json({ error: "Name, Roll No, and Standard are required" });
  }
  const cleanName = String(name).trim();
  const cleanRoll = String(rollNo).trim();
  const stdStr = String(standard);
  let existingIndex = studentsCache.findIndex(
    (s) => s.name.trim().toLowerCase() === cleanName.toLowerCase() && s.rollNo.trim().toLowerCase() === cleanRoll.toLowerCase() && String(s.standard) === stdStr
  );
  if (existingIndex !== -1) {
    const existing = studentsCache[existingIndex];
    if (language) existing.language = language;
    if (avatar) existing.avatar = avatar;
    if (existingData && existingData.name && existingData.name.trim().toLowerCase() === cleanName.toLowerCase() && existingData.rollNo && existingData.rollNo.trim().toLowerCase() === cleanRoll.toLowerCase() && String(existingData.standard) === stdStr) {
      existing.learnCompleted = existing.learnCompleted || Boolean(existingData.learnCompleted);
      existing.evaluationCompleted = existing.evaluationCompleted || Boolean(existingData.evaluationCompleted);
      if (!existing.evaluationResult && existingData.evaluationResult) {
        existing.evaluationResult = existingData.evaluationResult;
      }
      if (!existing.weakTaskResult && existingData.weakTaskResult) {
        existing.weakTaskResult = existingData.weakTaskResult;
      }
      existing.xp = Math.max(existing.xp || 50, existingData.xp || 50);
      existing.badges = Array.from(/* @__PURE__ */ new Set([...existing.badges || [], ...existingData.badges || []]));
      existing.gameScores = mergeScores(existing.gameScores, existingData.gameScores);
      if (existingData.learnQuizScores) {
        existing.learnQuizScores = { ...existing.learnQuizScores || {}, ...existingData.learnQuizScores };
        const qEntries = Object.values(existing.learnQuizScores);
        const totCor = qEntries.reduce((acc, q) => acc + (q.correct || 0), 0);
        const totQ = qEntries.reduce((acc, q) => acc + (q.total || 0), 0);
        existing.learnQuizScore = totQ > 0 ? Math.round(totCor / totQ * 100) : existingData.learnQuizScore ?? existing.learnQuizScore;
      }
    }
    existing.updatedAt = (/* @__PURE__ */ new Date()).toISOString();
    saveStudents(studentsCache);
    return res.json(existing);
  }
  const duplicateRollIndex = studentsCache.findIndex(
    (s) => String(s.standard) === stdStr && s.rollNo.trim().toLowerCase() === cleanRoll.toLowerCase() && s.name.trim().toLowerCase() !== cleanName.toLowerCase()
  );
  if (duplicateRollIndex !== -1) {
    const existingWithRoll = studentsCache[duplicateRollIndex];
    return res.status(400).json({
      error: `Roll number ${cleanRoll} in standard ${stdStr} is already assigned to student "${existingWithRoll.name}". Roll numbers must be unique within a standard.`
    });
  }
  const newStudent = {
    id: `std-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    name: cleanName,
    rollNo: cleanRoll,
    standard: stdStr,
    language: language || "en",
    avatar: avatar || "\u{1F981}",
    xp: 50,
    badges: ["Welcome Explorer \u{1F31F}"],
    learnCompleted: false,
    gameScores: {
      numeracy: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
      addition: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
      subtraction: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
      multiplication: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
      division: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 }
    },
    evaluationCompleted: false,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  studentsCache.push(newStudent);
  saveStudents(studentsCache);
  res.json(newStudent);
});
app.put("/api/students/:id", (req, res) => {
  const { id } = req.params;
  const updates = req.body;
  let index = studentsCache.findIndex((s) => s.id === id);
  if (index === -1) {
    if (updates.name && updates.rollNo && updates.standard) {
      index = studentsCache.findIndex(
        (s) => s.name.trim().toLowerCase() === String(updates.name).trim().toLowerCase() && s.rollNo.trim().toLowerCase() === String(updates.rollNo).trim().toLowerCase() && String(s.standard) === String(updates.standard)
      );
    }
  }
  if (index === -1) {
    const newStudent = {
      id,
      name: updates.name || "Student",
      rollNo: updates.rollNo || "1",
      standard: updates.standard || "1",
      language: updates.language || "en",
      avatar: updates.avatar || "\u{1F981}",
      xp: updates.xp || 50,
      badges: updates.badges || ["Welcome Explorer \u{1F31F}"],
      learnCompleted: Boolean(updates.learnCompleted),
      gameScores: updates.gameScores || {
        numeracy: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
        addition: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
        subtraction: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
        multiplication: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
        division: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 }
      },
      evaluationCompleted: Boolean(updates.evaluationCompleted),
      evaluationResult: updates.evaluationResult,
      weakTaskResult: updates.weakTaskResult,
      updatedAt: (/* @__PURE__ */ new Date()).toISOString()
    };
    studentsCache.push(newStudent);
    saveStudents(studentsCache);
    return res.json(newStudent);
  }
  const currentStudent = studentsCache[index];
  const mergedScores = updates.gameScores ? mergeScores(currentStudent.gameScores, updates.gameScores) : currentStudent.gameScores;
  const mergedBadges = updates.badges ? Array.from(/* @__PURE__ */ new Set([...currentStudent.badges || [], ...updates.badges])) : currentStudent.badges;
  let mergedQuizScores = currentStudent.learnQuizScores || {};
  if (updates.learnQuizScores) {
    mergedQuizScores = { ...mergedQuizScores, ...updates.learnQuizScores };
  }
  const qEntries = Object.values(mergedQuizScores);
  const totCor = qEntries.reduce((acc, q) => acc + (q.correct || 0), 0);
  const totQ = qEntries.reduce((acc, q) => acc + (q.total || 0), 0);
  const mergedQuizScore = totQ > 0 ? Math.round(totCor / totQ * 100) : updates.learnQuizScore ?? currentStudent.learnQuizScore;
  studentsCache[index] = {
    ...currentStudent,
    ...updates,
    gameScores: mergedScores,
    xp: updates.xp ? Math.max(currentStudent.xp || 50, updates.xp) : currentStudent.xp,
    badges: mergedBadges,
    learnCompleted: updates.learnCompleted !== void 0 ? Boolean(updates.learnCompleted) : currentStudent.learnCompleted,
    learnQuizScores: mergedQuizScores,
    learnQuizScore: mergedQuizScore,
    evaluationCompleted: updates.evaluationCompleted !== void 0 ? Boolean(updates.evaluationCompleted) : currentStudent.evaluationCompleted,
    evaluationResult: updates.evaluationResult !== void 0 ? updates.evaluationResult : currentStudent.evaluationResult,
    weakTaskResult: updates.weakTaskResult !== void 0 ? updates.weakTaskResult : currentStudent.weakTaskResult,
    updatedAt: (/* @__PURE__ */ new Date()).toISOString()
  };
  saveStudents(studentsCache);
  res.json(studentsCache[index]);
});
app.delete("/api/students/:id", (req, res) => {
  const { id } = req.params;
  const name = req.query.name ? String(req.query.name).trim().toLowerCase() : "";
  const rollNo = req.query.rollNo ? String(req.query.rollNo).trim().toLowerCase() : "";
  const standard = req.query.standard ? String(req.query.standard).trim() : "";
  const initialCount = studentsCache.length;
  studentsCache = studentsCache.filter((s) => {
    if (s.id === id) return false;
    const parts = id.split("-");
    if (parts.length >= 2) {
      const std = parts[0];
      const roll = parts.slice(1).join("-");
      if (String(s.standard) === std && s.rollNo.trim().toLowerCase() === roll.trim().toLowerCase()) {
        return false;
      }
    }
    if (name && rollNo && standard) {
      if (s.name.trim().toLowerCase() === name && s.rollNo.trim().toLowerCase() === rollNo && String(s.standard) === standard) {
        return false;
      }
    }
    return true;
  });
  saveStudents(studentsCache);
  res.json({
    success: true,
    message: "Student deleted successfully",
    removedCount: initialCount - studentsCache.length
  });
});
app.post("/api/gemini/generate-problem", async (req, res) => {
  const { standard, topic, weakAreas, language } = req.body;
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === "MY_GEMINI_API_KEY") {
    return res.json({
      success: true,
      problem: {
        question: language === "gu" ? "\u0AB5\u0ABF\u0AB6\u0AC7\u0AB7 \u0AAE\u0AB9\u0ABE\u0AB5\u0AB0\u0ACB \u0AAA\u0ACD\u0AB0\u0AB6\u0ACD\u0AA8" : language === "hi" ? "\u0935\u093F\u0936\u0947\u0937 \u0905\u092D\u094D\u092F\u093E\u0938 \u092A\u094D\u0930\u0936\u094D\u0928" : "Targeted Practice Problem",
        options: ["1", "2", "3", "4"],
        correctAnswer: 0,
        explanation: "Great practice!"
      },
      fallback: true
    });
  }
  try {
    const prompt = `You are a warm, joyful primary school math tutor for Indian students under NIPUN Bharat.
Standard: ${standard} (Balvatika: 1-10; Std 1: 1-50 no carrying/borrowing; Std 2: 1-100; Std 3: 1-1000; Std 4: 1-10000; Std 5: 1-100000).
Topic: ${topic}
Student weak areas: ${weakAreas ? JSON.stringify(weakAreas) : "Needs visual practice"}
Language: ${language || "en"} (if 'gu' write Gujarati, if 'hi' write Hindi, if 'en' write English).

Generate 1 custom child-friendly question with 4 options and the correct answer index.
Output JSON only with keys:
{
  "question": "string",
  "options": ["opt1", "opt2", "opt3", "opt4"],
  "correctAnswer": 0,
  "explanation": "short sweet 1-sentence hint or celebration",
  "visualPrompt": "string describing visual aid"
}`;
    const response = await ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents: prompt,
      config: {
        responseMimeType: "application/json"
      }
    });
    const parsed = JSON.parse(response.text || "{}");
    return res.json({ success: true, problem: parsed });
  } catch (error) {
    console.log("Gemini generate-problem handled fallback:", error?.message);
    return res.json({
      success: true,
      problem: {
        question: language === "gu" ? "\u0AB5\u0ABF\u0AB6\u0AC7\u0AB7 \u0AAE\u0AB9\u0ABE\u0AB5\u0AB0\u0ACB \u0AAA\u0ACD\u0AB0\u0AB6\u0ACD\u0AA8" : language === "hi" ? "\u0935\u093F\u0936\u0947\u0937 \u0905\u092D\u094D\u092F\u093E\u0938 \u092A\u094D\u0930\u0936\u094D\u0928" : "Targeted Practice Problem",
        options: ["1", "2", "3", "4"],
        correctAnswer: 0,
        explanation: "Great practice!"
      },
      fallback: true
    });
  }
});
function generatePedagogicalExplanation(question, userAnswer, correctAnswer, lang) {
  if (lang === "gu") {
    if (question.includes("+")) {
      return `\u0A96\u0AC2\u0AAC \u0AB8\u0AB0\u0AB8 \u0AAA\u0ACD\u0AB0\u0AAF\u0ABE\u0AB8! \u{1F31F} \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ACB \u0A95\u0AB0\u0AB5\u0ABE \u0AAE\u0ABE\u0A9F\u0AC7 \u0AAA\u0AB9\u0AC7\u0AB2\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0AA5\u0AC0 \u0A86\u0A97\u0AB3 \u0AAC\u0AC0\u0A9C\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A9C\u0AC7\u0A9F\u0AB2\u0ABE \u0AA1\u0A97\u0AB2\u0ABE\u0A82 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0AB0\u0AC7\u0A96\u0ABE \u0AAA\u0AB0 \u0A95\u0AC2\u0AA6\u0ACB, \u0AA4\u0AC7\u0AA5\u0AC0 \u0AB8\u0ABE\u0A9A\u0ACB \u0A9C\u0AB5\u0ABE\u0AAC ${correctAnswer} \u0AAE\u0AB3\u0AC7 \u0A9B\u0AC7!`;
    }
    if (question.includes("-")) {
      return `\u0AB8\u0AB0\u0AB8 \u0A97\u0AA3\u0AA4\u0AB0\u0AC0! \u{1F4A1} \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0 \u0A8F\u0A9F\u0AB2\u0AC7 \u0AB5\u0AB8\u0ACD\u0AA4\u0AC1\u0A93 \u0A93\u0A9B\u0AC0 \u0A95\u0AB0\u0AB5\u0AC0 \u0A85\u0AA5\u0AB5\u0ABE \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0AB0\u0AC7\u0A96\u0ABE \u0AAA\u0AB0 \u0AAA\u0ABE\u0A9B\u0AB3 \u0AA1\u0A97\u0AB2\u0ABE\u0A82 \u0A95\u0AC2\u0AA6\u0AB5\u0AC1\u0A82. \u0AA4\u0AC7\u0AA5\u0AC0 \u0AB8\u0ABE\u0A9A\u0ACB \u0A9C\u0AB5\u0ABE\u0AAC ${correctAnswer} \u0A9B\u0AC7!`;
    }
    if (question.includes("\xD7") || question.includes("\u0A9C\u0AC2\u0AA5")) {
      return `\u0A85\u0AA6\u0ACD\u0AAD\u0AC1\u0AA4! \u{1F338} \u0A97\u0AC1\u0AA3\u0ABE\u0A95\u0ABE\u0AB0 \u0A8F\u0A9F\u0AB2\u0AC7 \u0A8F\u0A95 \u0A9C \u0A9C\u0AC2\u0AA5\u0AA8\u0AC0 \u0AB5\u0AB8\u0ACD\u0AA4\u0AC1\u0A93\u0AA8\u0AC7 \u0AB5\u0ABE\u0AB0\u0A82\u0AB5\u0ABE\u0AB0 \u0A8F\u0A95\u0AB8\u0ABE\u0AA5\u0AC7 \u0A97\u0AA3\u0AB5\u0AC0. \u0AA4\u0AC7\u0AA5\u0AC0 \u0AB8\u0ABE\u0A9A\u0ACB \u0A9C\u0AB5\u0ABE\u0AAC ${correctAnswer} \u0AA5\u0ABE\u0AAF \u0A9B\u0AC7!`;
    }
    if (question.includes("\xF7") || question.includes("\u0AB5\u0AB9\u0AC7\u0A82\u0A9A")) {
      return `\u0AB6\u0ABE\u0AAC\u0ABE\u0AB6! \u{1F3D8}\uFE0F \u0AAD\u0ABE\u0A97\u0ABE\u0A95\u0ABE\u0AB0 \u0A8F\u0A9F\u0AB2\u0AC7 \u0AAC\u0AA7\u0AC0 \u0AB5\u0AB8\u0ACD\u0AA4\u0AC1\u0A93\u0AA8\u0AC7 \u0AB8\u0AB0\u0A96\u0AC7 \u0AAD\u0ABE\u0A97\u0AC7 \u0AB5\u0AB9\u0AC7\u0A82\u0A9A\u0AB5\u0AC0. \u0AA4\u0AC7\u0AA5\u0AC0 \u0AA6\u0AB0\u0AC7\u0A95\u0AA8\u0AC7 ${correctAnswer} \u0AAE\u0AB3\u0AC7!`;
    }
    if (question.includes("\u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0A95\u0ABF\u0A82\u0AAE\u0AA4") || question.includes("\u0AB8\u0ACD\u0AA5\u0ABE\u0AA8")) {
      return `\u0A96\u0AC2\u0AAC \u0AB8\u0AC1\u0A82\u0AA6\u0AB0! \u{1F9EE} \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0A95\u0ABF\u0A82\u0AAE\u0AA4 \u0A85\u0A82\u0A95 \u0A95\u0AAF\u0ABE \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0AAE\u0ABE\u0A82 (\u0A8F\u0A95\u0AAE, \u0AA6\u0AB6\u0A95, \u0AB8\u0ACB \u0A95\u0AC7 \u0AB9\u0A9C\u0ABE\u0AB0) \u0A9B\u0AC7 \u0AA4\u0AC7\u0AA8\u0ABE \u0AAA\u0AB0 \u0A86\u0AA7\u0ABE\u0AB0 \u0AB0\u0ABE\u0A96\u0AC7 \u0A9B\u0AC7. \u0AA4\u0AC7\u0AA5\u0AC0 \u0AB8\u0ABE\u0A9A\u0ACB \u0A9C\u0AB5\u0ABE\u0AAC ${correctAnswer} \u0A9B\u0AC7!`;
    }
    return `\u0A96\u0AC2\u0AAC \u0AB8\u0ABE\u0AB0\u0ACB \u0AAA\u0ACD\u0AB0\u0AAF\u0ABE\u0AB8! \u{1F388} \u0AB5\u0AB8\u0ACD\u0AA4\u0AC1\u0A93 \u0AA7\u0AC0\u0AAE\u0AC7 \u0AA7\u0AC0\u0AAE\u0AC7 \u0A97\u0AA3\u0AC0\u0AA8\u0AC7 \u0A95\u0AC7 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0AB0\u0AC7\u0A96\u0ABE\u0AA8\u0AC0 \u0AAE\u0AA6\u0AA6\u0AA5\u0AC0 \u0A97\u0AA3\u0AA4\u0AB0\u0AC0 \u0A95\u0AB0\u0AA4\u0ABE\u0A82 \u0AB8\u0ABE\u0A9A\u0ACB \u0A9C\u0AB5\u0ABE\u0AAC ${correctAnswer} \u0AAE\u0AB3\u0AC7 \u0A9B\u0AC7!`;
  }
  if (lang === "hi") {
    if (question.includes("+")) {
      return `\u092C\u0939\u0941\u0924 \u0938\u0941\u0902\u0926\u0930 \u092A\u094D\u0930\u092F\u093E\u0938! \u{1F31F} \u091C\u094B\u0921\u093C \u0915\u0930\u0928\u0947 \u0915\u0947 \u0932\u093F\u090F \u092A\u0939\u0932\u0940 \u0938\u0902\u0916\u094D\u092F\u093E \u0938\u0947 \u0906\u0917\u0947 \u0926\u0942\u0938\u0930\u0940 \u0938\u0902\u0916\u094D\u092F\u093E \u091C\u093F\u0924\u0928\u0947 \u0915\u0926\u092E \u0938\u0902\u0916\u094D\u092F\u093E \u0930\u0947\u0916\u093E \u092A\u0930 \u0915\u0942\u0926\u0947\u0902, \u0907\u0938\u0932\u093F\u090F \u0938\u0939\u0940 \u0909\u0924\u094D\u0924\u0930 ${correctAnswer} \u0939\u0948!`;
    }
    if (question.includes("-")) {
      return `\u0905\u091A\u094D\u091B\u093E \u092A\u094D\u0930\u092F\u093E\u0938! \u{1F4A1} \u0918\u091F\u093E\u0935 \u0915\u093E \u0905\u0930\u094D\u0925 \u0939\u0948 \u0915\u0941\u0932 \u0935\u0938\u094D\u0924\u0941\u0913\u0902 \u092E\u0947\u0902 \u0938\u0947 \u0915\u092E \u0915\u0930\u0928\u093E \u092F\u093E \u0938\u0902\u0916\u094D\u092F\u093E \u0930\u0947\u0916\u093E \u092A\u0930 \u092A\u0940\u091B\u0947 \u0915\u0926\u092E \u091A\u0932\u0928\u093E\u0964 \u0907\u0938\u0932\u093F\u090F \u0938\u0939\u0940 \u0909\u0924\u094D\u0924\u0930 ${correctAnswer} \u0939\u0948!`;
    }
    if (question.includes("\xD7") || question.includes("\u0938\u092E\u0942\u0939")) {
      return `\u0905\u0926\u094D\u092D\u0941\u0924! \u{1F338} \u0917\u0941\u0923\u093E \u0915\u093E \u0905\u0930\u094D\u0925 \u0939\u0948 \u0938\u092E\u093E\u0928 \u0938\u092E\u0942\u0939\u094B\u0902 \u0915\u094B \u092C\u093E\u0930-\u092C\u093E\u0930 \u090F\u0915 \u0938\u093E\u0925 \u091C\u094B\u0921\u093C\u0928\u093E\u0964 \u0907\u0938\u0932\u093F\u090F \u0938\u0939\u0940 \u0909\u0924\u094D\u0924\u0930 ${correctAnswer} \u092C\u0928\u0924\u093E \u0939\u0948!`;
    }
    if (question.includes("\xF7") || question.includes("\u092C\u093E\u0902\u091F")) {
      return `\u0936\u093E\u092C\u093E\u0936! \u{1F3D8}\uFE0F \u092D\u093E\u0917 \u0915\u093E \u0905\u0930\u094D\u0925 \u0939\u0948 \u0935\u0938\u094D\u0924\u0941\u0913\u0902 \u0915\u094B \u0938\u092D\u0940 \u092E\u093F\u0924\u094D\u0930\u094B\u0902 \u092E\u0947\u0902 \u092C\u0930\u093E\u092C\u0930-\u092C\u0930\u093E\u092C\u0930 \u092C\u093E\u0902\u091F\u0928\u093E\u0964 \u0907\u0938\u0932\u093F\u090F \u092A\u094D\u0930\u0924\u094D\u092F\u0947\u0915 \u0915\u094B ${correctAnswer} \u092E\u093F\u0932\u0947\u0902\u0917\u0947!`;
    }
    if (question.includes("\u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928")) {
      return `\u092C\u0939\u0941\u0924 \u0938\u0941\u0902\u0926\u0930! \u{1F9EE} \u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928 \u0907\u0938 \u092C\u093E\u0924 \u092A\u0930 \u0928\u093F\u0930\u094D\u092D\u0930 \u0915\u0930\u0924\u093E \u0939\u0948 \u0915\u093F \u0905\u0902\u0915 \u0915\u093F\u0938 \u0938\u094D\u0925\u093E\u0928 (\u0907\u0915\u093E\u0908, \u0926\u0939\u093E\u0908, \u0938\u0948\u0915\u0921\u093C\u093E, \u0939\u091C\u093E\u0930) \u092A\u0930 \u0939\u0948\u0964 \u0907\u0938\u0932\u093F\u090F \u0938\u0939\u0940 \u0909\u0924\u094D\u0924\u0930 ${correctAnswer} \u0939\u0948!`;
    }
    return `\u0936\u093E\u0928\u0926\u093E\u0930 \u092A\u094D\u0930\u092F\u093E\u0938! \u{1F388} \u0935\u0938\u094D\u0924\u0941\u0913\u0902 \u0915\u094B \u0927\u0940\u0930\u0947-\u0927\u0940\u0930\u0947 \u0917\u093F\u0928\u0915\u0930 \u0905\u0925\u0935\u093E \u0938\u0902\u0916\u094D\u092F\u093E \u0930\u0947\u0916\u093E \u0915\u0940 \u0938\u0939\u093E\u092F\u0924\u093E \u0938\u0947 \u0926\u0947\u0916\u0928\u0947 \u092A\u0930 \u0938\u0939\u0940 \u0909\u0924\u094D\u0924\u0930 ${correctAnswer} \u092E\u093F\u0932\u0924\u093E \u0939\u0948!`;
  }
  if (question.includes("+")) {
    return `Super effort! \u{1F31F} To add, start at the first number and jump forward on the number line to reach the correct answer ${correctAnswer}!`;
  }
  if (question.includes("-")) {
    return `Great try! \u{1F4A1} Subtraction means taking away objects or hopping backwards. That is why the correct answer is ${correctAnswer}!`;
  }
  if (question.includes("\xD7") || question.includes("groups")) {
    return `Brilliant work! \u{1F338} Multiplication is simply counting equal groups together. So the correct answer is ${correctAnswer}!`;
  }
  if (question.includes("\xF7") || question.includes("shared")) {
    return `Well done! \u{1F3D8}\uFE0F Division means sharing things equally among friends. So each one gets ${correctAnswer}!`;
  }
  return `Great try! \u{1F388} By counting objects step by step or hopping along the number line, we find the correct answer is ${correctAnswer}!`;
}
app.post("/api/gemini/explain", async (req, res) => {
  const { question, userAnswer, correctAnswer, standard, language } = req.body;
  const lang = language || "en";
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const hasValidKey = apiKey && apiKey !== "MY_GEMINI_API_KEY" && apiKey.length > 10;
  if (!hasValidKey) {
    const explanation = generatePedagogicalExplanation(question || "", userAnswer || "", correctAnswer || "", lang);
    return res.json({ success: true, explanation });
  }
  try {
    let langInstruction = "Write in clear, warm, child-friendly English.";
    if (lang === "gu") {
      langInstruction = "CRITICAL RULE: You MUST write the ENTIRE explanation ONLY in pure GUJARATI (\u0A97\u0AC1\u0A9C\u0AB0\u0ABE\u0AA4\u0AC0 \u0AB2\u0ABF\u0AAA\u0ABF). Do NOT write any English words. Use Gujarati numerals (\u0AE6,\u0AE7,\u0AE8,\u0AE9,\u0AEA,\u0AEB,\u0AEC,\u0AED,\u0AEE,\u0AEF) if mentioning numbers.";
    } else if (lang === "hi") {
      langInstruction = "CRITICAL RULE: You MUST write the ENTIRE explanation ONLY in pure HINDI (\u0926\u0947\u0935\u0928\u093E\u0917\u0930\u0940 \u0932\u093F\u092A\u093F). Do NOT write any English words. Use Hindi numerals (\u0966,\u0967,\u0968,\u0969,\u096A,\u096B,\u096C,\u096D,\u096E,\u096F) if mentioning numbers.";
    }
    const prompt = `You are "GanitMitra", a cute, loving cartoon mascot math tutor for an elementary child in standard ${standard}.
Math question: "${question}".
Child chose: "${userAnswer}".
Correct answer: "${correctAnswer}".

Instruction:
${langInstruction}

In 2 short, loving, easy-to-understand sentences:
1. Praise their effort warmly.
2. Explain the correct answer using a visual concept (like apples, balloons, frog hops, or fingers).
Zero technical jargon.`;
    const apiCall = ai.models.generateContent({
      model: "gemini-3.8-flash",
      contents: prompt
    }).catch((err) => {
      console.log("Gemini explain API call graceful catch:", err?.message || err);
      return null;
    });
    const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 3500));
    const response = await Promise.race([apiCall, timeoutPromise]);
    if (response?.text) {
      return res.json({ success: true, explanation: response.text });
    }
    const explanation = generatePedagogicalExplanation(question || "", userAnswer || "", correctAnswer || "", lang);
    return res.json({ success: true, explanation });
  } catch (error) {
    console.log("Gemini explain graceful catch:", error?.message);
    const explanation = generatePedagogicalExplanation(question || "", userAnswer || "", correctAnswer || "", lang);
    return res.json({ success: true, explanation });
  }
});
function parseDigitsToAscii(str) {
  const guDigits = { "\u0AE6": "0", "\u0AE7": "1", "\u0AE8": "2", "\u0AE9": "3", "\u0AEA": "4", "\u0AEB": "5", "\u0AEC": "6", "\u0AED": "7", "\u0AEE": "8", "\u0AEF": "9" };
  const hiDigits = { "\u0966": "0", "\u0967": "1", "\u0968": "2", "\u0969": "3", "\u096A": "4", "\u096B": "5", "\u096C": "6", "\u096D": "7", "\u096E": "8", "\u096F": "9" };
  return str.replace(/[૦-૯]/g, (m) => guDigits[m] || m).replace(/[०-९]/g, (m) => hiDigits[m] || m);
}
function formatDigitsLocal(num, lang) {
  const s = String(num);
  if (lang === "gu") {
    const gu = ["\u0AE6", "\u0AE7", "\u0AE8", "\u0AE9", "\u0AEA", "\u0AEB", "\u0AEC", "\u0AED", "\u0AEE", "\u0AEF"];
    return s.replace(/\d/g, (d) => gu[parseInt(d, 10)]);
  }
  if (lang === "hi") {
    const hi = ["\u0966", "\u0967", "\u0968", "\u0969", "\u096A", "\u096B", "\u096C", "\u096D", "\u096E", "\u096F"];
    return s.replace(/\d/g, (d) => hi[parseInt(d, 10)]);
  }
  return s;
}
function solveMathQuery(msg, lang) {
  const rawLower = msg.toLowerCase();
  const cleanMsg = parseDigitsToAscii(msg);
  const multMatch = cleanMsg.match(/(\d+)\s*[*xX×]\s*(\d+)/);
  if (multMatch) {
    const a = parseInt(multMatch[1], 10);
    const b = parseInt(multMatch[2], 10);
    const prod = a * b;
    const aStr = String(a);
    const onesDigit = parseInt(aStr[aStr.length - 1], 10);
    const onesProd = onesDigit * b;
    const onesWrite = onesProd % 10;
    const onesCarry = Math.floor(onesProd / 10);
    if (lang === "gu") {
      let carryText = `\u2022 \u0A8F\u0A95\u0AAE \u0A97\u0AA3\u0AA4\u0AB0\u0AC0: ${formatDigitsLocal(onesDigit, lang)} \xD7 ${formatDigitsLocal(b, lang)} = ${formatDigitsLocal(onesProd, lang)}. \u0A8F\u0A95\u0AAE\u0AAE\u0ABE\u0A82 ${formatDigitsLocal(onesWrite, lang)} \u0AB2\u0A96\u0ACB`;
      if (onesCarry > 0) {
        carryText += ` \u0A85\u0AA8\u0AC7 \u0AA6\u0AB6\u0A95\u0AA8\u0ABE \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8 \u0AAA\u0AB0 ${formatDigitsLocal(onesCarry, lang)} \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0 \u0A9A\u0AA1\u0ABE\u0AB5\u0ACB!`;
      }
      return `\u{1F31F} ${formatDigitsLocal(a, lang)} \xD7 ${formatDigitsLocal(b, lang)} \u0AA8\u0ACB \u0AAA\u0A97\u0AA5\u0ABF\u0AAF\u0ABE\u0A82\u0AB5\u0ABE\u0AB0 \u0A97\u0AC1\u0AA3\u0ABE\u0A95\u0ABE\u0AB0:
` + carryText + `
\u2022 \u0A86\u0A97\u0AB3\u0AA8\u0ABE \u0A85\u0A82\u0A95\u0ACB\u0AA8\u0ACB \u0A97\u0AC1\u0AA3\u0ABE\u0A95\u0ABE\u0AB0 \u0A95\u0AB0\u0AC0 \u0AA4\u0AC7\u0AAE\u0ABE\u0A82 \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0 \u0A89\u0AAE\u0AC7\u0AB0\u0ACB.
\u2705 \u0A85\u0A82\u0AA4\u0ABF\u0AAE \u0AB8\u0ABE\u0A9A\u0ACB \u0A97\u0AC1\u0AA3\u0ABE\u0A95\u0ABE\u0AB0 = ${formatDigitsLocal(prod, lang)} \u{1F3AF}`;
    }
    if (lang === "hi") {
      let carryText = `\u2022 \u0907\u0915\u093E\u0908 \u0917\u0923\u0928\u093E: ${formatDigitsLocal(onesDigit, lang)} \xD7 ${formatDigitsLocal(b, lang)} = ${formatDigitsLocal(onesProd, lang)}. \u0907\u0915\u093E\u0908 \u092E\u0947\u0902 ${formatDigitsLocal(onesWrite, lang)} \u0932\u093F\u0916\u0947\u0902`;
      if (onesCarry > 0) {
        carryText += ` \u0914\u0930 \u0926\u0939\u093E\u0908 \u092A\u0930 ${formatDigitsLocal(onesCarry, lang)} \u0939\u093E\u0938\u093F\u0932 \u091C\u094B\u0921\u093C\u0947\u0902!`;
      }
      return `\u{1F31F} ${formatDigitsLocal(a, lang)} \xD7 ${formatDigitsLocal(b, lang)} \u0915\u093E \u091A\u0930\u0923\u092C\u0926\u094D\u0927 \u0917\u0941\u0923\u093E:
` + carryText + `
\u2022 \u0906\u0917\u0947 \u0915\u0947 \u0905\u0902\u0915\u094B\u0902 \u0915\u093E \u0917\u0941\u0923\u093E \u0915\u0930\u0915\u0947 \u0939\u093E\u0938\u093F\u0932 \u091C\u094B\u0921\u093C\u0924\u0947 \u091C\u093E\u090F\u0902\u0964
\u2705 \u0905\u0902\u0924\u093F\u092E \u0938\u0939\u0940 \u0909\u0924\u094D\u0924\u0930 = ${formatDigitsLocal(prod, lang)} \u{1F3AF}`;
    }
    return `\u{1F31F} Step-by-Step Multiplication for ${a} \xD7 ${b}:
\u2022 Ones Place: ${onesDigit} \xD7 ${b} = ${onesProd}. Write ${onesWrite}` + (onesCarry > 0 ? ` and carry ${onesCarry} to Tens!
` : "\n") + `\u2022 Multiply remaining digits and add the carries.
\u2705 Final Answer = ${prod} \u{1F3AF}`;
  }
  const subMatch = cleanMsg.match(/(\d+)\s*[-−]\s*(\d+)/);
  if (subMatch) {
    const a = parseInt(subMatch[1], 10);
    const b = parseInt(subMatch[2], 10);
    const diff = a - b;
    const aOnes = a % 10;
    const bOnes = b % 10;
    const needsBorrow = aOnes < bOnes;
    if (lang === "gu") {
      let borrowExplanation = needsBorrow ? `\u2022 \u0A8F\u0A95\u0AAE\u0AA8\u0ACB \u0A85\u0A82\u0A95 (${formatDigitsLocal(aOnes, lang)}) \u0AA8\u0ABE\u0AA8\u0ACB \u0AB9\u0ACB\u0AB5\u0ABE\u0AA5\u0AC0 \u0AA6\u0AB6\u0A95\u0AAE\u0ABE\u0A82\u0AA5\u0AC0 \u0AE7 \u0AA6\u0AB6\u0A95\u0ACB \u0AB2\u0ACB (\u0A9C\u0AC7\u0AA5\u0AC0 \u0A8F\u0A95\u0AAE ${formatDigitsLocal(aOnes + 10, lang)} \u0AAC\u0AA8\u0AB6\u0AC7)!
\u2022 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0: ${formatDigitsLocal(aOnes + 10, lang)} - ${formatDigitsLocal(bOnes, lang)} = ${formatDigitsLocal(aOnes + 10 - bOnes, lang)}.
` : `\u2022 \u0A8F\u0A95\u0AAE\u0AAE\u0ABE\u0A82\u0AA5\u0AC0 \u0A8F\u0A95\u0AAE \u0AAC\u0ABE\u0AA6 \u0A95\u0AB0\u0ACB: ${formatDigitsLocal(aOnes, lang)} - ${formatDigitsLocal(bOnes, lang)} = ${formatDigitsLocal(aOnes - bOnes, lang)}.
`;
      return `\u{1F334} ${formatDigitsLocal(a, lang)} - ${formatDigitsLocal(b, lang)} \u0AA8\u0AC0 \u0AAA\u0A97\u0AA5\u0ABF\u0AAF\u0ABE\u0A82\u0AB5\u0ABE\u0AB0 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0:
` + borrowExplanation + `\u2022 \u0AA6\u0AB6\u0A95\u0AA8\u0ABE \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0AA8\u0AC0 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0 \u0AAA\u0AC2\u0AB0\u0AC0 \u0A95\u0AB0\u0ACB.
\u2705 \u0AB8\u0ABE\u0A9A\u0ACB \u0A9C\u0AB5\u0ABE\u0AAC = ${formatDigitsLocal(diff, lang)} \u{1F4A1}`;
    }
    if (lang === "hi") {
      let borrowExplanation = needsBorrow ? `\u2022 \u0907\u0915\u093E\u0908 \u0915\u093E \u0905\u0902\u0915 (${formatDigitsLocal(aOnes, lang)}) \u091B\u094B\u091F\u093E \u0939\u094B\u0928\u0947 \u0938\u0947 \u0926\u0939\u093E\u0908 \u0938\u0947 \u0967 \u0909\u0927\u093E\u0930 \u0932\u0947\u0902 (\u0907\u0915\u093E\u0908 ${formatDigitsLocal(aOnes + 10, lang)} \u092C\u0928 \u091C\u093E\u090F\u0917\u0940)!
\u2022 \u0918\u091F\u093E\u0935: ${formatDigitsLocal(aOnes + 10, lang)} - ${formatDigitsLocal(bOnes, lang)} = ${formatDigitsLocal(aOnes + 10 - bOnes, lang)}.
` : `\u2022 \u0907\u0915\u093E\u0908 \u092E\u0947\u0902 \u0938\u0947 \u0907\u0915\u093E\u0908 \u0918\u091F\u093E\u090F\u0902: ${formatDigitsLocal(aOnes, lang)} - ${formatDigitsLocal(bOnes, lang)} = ${formatDigitsLocal(aOnes - bOnes, lang)}.
`;
      return `\u{1F334} ${formatDigitsLocal(a, lang)} - ${formatDigitsLocal(b, lang)} \u0915\u093E \u091A\u0930\u0923\u092C\u0926\u094D\u0927 \u0918\u091F\u093E\u0935:
` + borrowExplanation + `\u2022 \u0926\u0939\u093E\u0908 \u0915\u0947 \u0938\u094D\u0925\u093E\u0928 \u0915\u093E \u0918\u091F\u093E\u0935 \u092A\u0942\u0930\u093E \u0915\u0930\u0947\u0902\u0964
\u2705 \u0938\u0939\u0940 \u0909\u0924\u094D\u0924\u0930 = ${formatDigitsLocal(diff, lang)} \u{1F4A1}`;
    }
    return `\u{1F334} Step-by-Step Subtraction for ${a} - ${b}:
` + (needsBorrow ? `\u2022 Since ${aOnes} < ${bOnes}, borrow 1 Ten into 10 Ones (making ${aOnes + 10})!
\u2022 Subtract Ones: ${aOnes + 10} - ${bOnes} = ${aOnes + 10 - bOnes}.
` : `\u2022 Subtract Ones: ${aOnes} - ${bOnes} = ${aOnes - bOnes}.
`) + `\u2022 Subtract Tens place.
\u2705 Final Result = ${diff} \u{1F4A1}`;
  }
  const divMatch = cleanMsg.match(/(\d+)\s*[/÷]\s*(\d+)/);
  if (divMatch) {
    const a = parseInt(divMatch[1], 10);
    const b = parseInt(divMatch[2], 10);
    if (b > 0) {
      const q = Math.floor(a / b);
      const r = a % b;
      if (lang === "gu") {
        return `\u{1F3D8}\uFE0F ${formatDigitsLocal(a, lang)} \xF7 ${formatDigitsLocal(b, lang)} \u0AA8\u0ACB \u0AB8\u0AB0\u0AB3 \u0AAD\u0ABE\u0A97\u0ABE\u0A95\u0ABE\u0AB0:
\u2022 \u0AAD\u0ABE\u0A9C\u0A95 ${formatDigitsLocal(b, lang)} \u0AB5\u0AA1\u0AC7 \u0AB8\u0ACC\u0AA5\u0AC0 \u0AA1\u0ABE\u0AAC\u0AC0 \u0AAC\u0ABE\u0A9C\u0AC1\u0AA8\u0ABE \u0A85\u0A82\u0A95\u0AA5\u0AC0 \u0AAD\u0ABE\u0A97 \u0A9A\u0AB2\u0ABE\u0AB5\u0ACB.
\u2022 \u0AA6\u0AB0\u0AC7\u0A95 \u0AB5\u0A96\u0AA4\u0AC7 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0 \u0A95\u0AB0\u0AC0 \u0A86\u0A97\u0AB2\u0ACB \u0A85\u0A82\u0A95 \u0AA8\u0AC0\u0A9A\u0AC7 \u0A89\u0AA4\u0ABE\u0AB0\u0ACB.
\u2705 \u0AAD\u0ABE\u0A97\u0AAB\u0AB3 = ${formatDigitsLocal(q, lang)} ${r > 0 ? `| \u0AB6\u0AC7\u0AB7 = ${formatDigitsLocal(r, lang)}` : "| (\u0AA8\u0ABF\u0A83\u0AB6\u0AC7\u0AB7)"} \u{1F31F}`;
      }
      if (lang === "hi") {
        return `\u{1F3D8}\uFE0F ${formatDigitsLocal(a, lang)} \xF7 ${formatDigitsLocal(b, lang)} \u0915\u093E \u0906\u0938\u093E\u0928 \u092D\u093E\u0917:
\u2022 \u092D\u093E\u091C\u0915 ${formatDigitsLocal(b, lang)} \u0938\u0947 \u092C\u093E\u0908\u0902 \u0913\u0930 \u0938\u0947 \u092D\u093E\u0917 \u0926\u0947\u0928\u093E \u092A\u094D\u0930\u093E\u0930\u0902\u092D \u0915\u0930\u0947\u0902\u0964
\u2022 \u0918\u091F\u093E\u0935 \u0915\u0930\u0915\u0947 \u0905\u0917\u0932\u093E \u0905\u0902\u0915 \u0928\u0940\u091A\u0947 \u0932\u093E\u090F\u0902\u0964
\u2705 \u092D\u093E\u0917\u092B\u0932 = ${formatDigitsLocal(q, lang)} ${r > 0 ? `| \u0936\u0947\u0937\u092B\u0932 = ${formatDigitsLocal(r, lang)}` : "| (\u092A\u0942\u0930\u094D\u0923 \u0935\u093F\u092D\u093E\u091C\u093F\u0924)"} \u{1F31F}`;
      }
      return `\u{1F3D8}\uFE0F Step-by-Step Division for ${a} \xF7 ${b}:
\u2022 Divide left-most digits by divisor ${b}.
\u2022 Multiply, subtract, and bring down the next digit.
\u2705 Quotient = ${q} ${r > 0 ? `| Remainder = ${r}` : "| (No remainder)"} \u{1F31F}`;
    }
  }
  const addMatch = cleanMsg.match(/(\d+)\s*\+\s*(\d+)/);
  if (addMatch) {
    const a = parseInt(addMatch[1], 10);
    const b = parseInt(addMatch[2], 10);
    const sum = a + b;
    const onesSum = a % 10 + b % 10;
    if (lang === "gu") {
      return `\u{1F34E} ${formatDigitsLocal(a, lang)} + ${formatDigitsLocal(b, lang)} \u0AA8\u0ACB \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ACB:
\u2022 \u0A8F\u0A95\u0AAE + \u0A8F\u0A95\u0AAE: ${formatDigitsLocal(a % 10, lang)} + ${formatDigitsLocal(b % 10, lang)} = ${formatDigitsLocal(onesSum, lang)}` + (onesSum > 9 ? ` (\u0A8F\u0A95\u0AAE\u0AAE\u0ABE\u0A82 ${formatDigitsLocal(onesSum % 10, lang)} \u0AB2\u0A96\u0ACB, \u0AA6\u0AB6\u0A95 \u0AAA\u0AB0 \u0AE7 \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0 \u0AAE\u0AC2\u0A95\u0ACB)!
` : ".\n") + `\u2022 \u0AA6\u0AB6\u0A95 + \u0AA6\u0AB6\u0A95 + \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0 \u0A89\u0AAE\u0AC7\u0AB0\u0ACB.
\u2705 \u0AB8\u0ABE\u0A9A\u0ACB \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ACB = ${formatDigitsLocal(sum, lang)} \u{1F31F}`;
    }
    if (lang === "hi") {
      return `\u{1F34E} ${formatDigitsLocal(a, lang)} + ${formatDigitsLocal(b, lang)} \u0915\u093E \u091C\u094B\u0921\u093C:
\u2022 \u0907\u0915\u093E\u0908 + \u0907\u0915\u093E\u0908: ${formatDigitsLocal(a % 10, lang)} + ${formatDigitsLocal(b % 10, lang)} = ${formatDigitsLocal(onesSum, lang)}` + (onesSum > 9 ? ` (\u0907\u0915\u093E\u0908 \u092E\u0947\u0902 ${formatDigitsLocal(onesSum % 10, lang)} \u0932\u093F\u0916\u0947\u0902, \u0926\u0939\u093E\u0908 \u092A\u0930 \u0967 \u0939\u093E\u0938\u093F\u0932 \u0932\u0917\u093E\u090F\u0902)!
` : ".\n") + `\u2022 \u0926\u0939\u093E\u0908 + \u0926\u0939\u093E\u0908 + \u0939\u093E\u0938\u093F\u0932 \u091C\u094B\u0921\u093C\u0947\u0902\u0964
\u2705 \u0938\u0939\u0940 \u092F\u094B\u0917 = ${formatDigitsLocal(sum, lang)} \u{1F31F}`;
    }
    return `\u{1F34E} Addition for ${a} + ${b}:
\u2022 Add Ones: ${a % 10} + ${b % 10} = ${onesSum}` + (onesSum > 9 ? ` (write ${onesSum % 10}, carry 1 to Tens)!
` : ".\n") + `\u2022 Add Tens place + carry.
\u2705 Total Sum = ${sum} \u{1F31F}`;
  }
  if (cleanMsg.includes("\u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0A95\u0ABF\u0A82\u0AAE\u0AA4") || cleanMsg.includes("\u0AB8\u0ACD\u0AA5\u0ABE\u0AA8") || cleanMsg.includes("\u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0ABF\u0A95") || cleanMsg.includes("\u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928") || rawLower.includes("place value") || rawLower.includes("expanded form")) {
    if (lang === "gu") {
      return `\u{1F9EE} \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0A95\u0ABF\u0A82\u0AAE\u0AA4 (Place Value) \u0A8F\u0A9F\u0AB2\u0AC7 \u0AB6\u0AC1\u0A82?
\u0A95\u0ACB\u0A88\u0AAA\u0AA3 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0AAE\u0ABE\u0A82 \u0A85\u0A82\u0A95 \u0A95\u0AAF\u0ABE \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8 \u0AAA\u0AB0 \u0AAC\u0AC7\u0AA0\u0ACB \u0A9B\u0AC7 \u0AA4\u0AC7\u0AA8\u0ABE \u0A86\u0AA7\u0ABE\u0AB0\u0AC7 \u0AA4\u0AC7\u0AA8\u0AC0 \u0A95\u0ABF\u0A82\u0AAE\u0AA4 \u0AA8\u0A95\u0ACD\u0A95\u0AC0 \u0AA5\u0ABE\u0AAF \u0A9B\u0AC7:
\u2022 \u0A8F\u0A95\u0AAE (Ones): \u0AE7 \u0AA5\u0AC0 \u0AEF (\u0A9B\u0AC2\u0A9F\u0ABE \u0AB8\u0ABF\u0A95\u0ACD\u0A95\u0ABE/\u0AAE\u0AA3\u0A95\u0ABE)
\u2022 \u0AA6\u0AB6\u0A95 (Tens): \u0AE7 \u0AA6\u0AB6\u0A95 = \u0AE7\u0AE6 \u0A8F\u0A95\u0AAE (\u0AE7\u0AE6 \u0AA8\u0AC1\u0A82 \u0A9C\u0AC2\u0AA5)
\u2022 \u0AB8\u0ACB (Hundreds): \u0AE7 \u0AB8\u0ACB = \u0AE7\u0AE6\u0AE6 (\u0AE7\u0AE6 \u0AA6\u0AB6\u0A95\u0AA8\u0AC1\u0A82 \u0A9C\u0AC2\u0AA5)
\u2022 \u0AB9\u0A9C\u0ABE\u0AB0 (Thousands): \u0AE7 \u0AB9\u0A9C\u0ABE\u0AB0 = \u0AE7\u0AE6\u0AE6\u0AE6
\u{1F4A1} \u0A89\u0AA6\u0ABE\u0AB9\u0AB0\u0AA3: \u0AE8\u0AEA\u0AEB = \u0AE8 \u0AB8\u0ACB (\u0AE8\u0AE6\u0AE6) + \u0AEA \u0AA6\u0AB6\u0A95 (\u0AEA\u0AE6) + \u0AEB \u0A8F\u0A95\u0AAE (\u0AEB)!`;
    }
    if (lang === "hi") {
      return `\u{1F9EE} \u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928 (Place Value) \u0915\u094D\u092F\u093E \u0939\u0948?
\u0938\u0902\u0916\u094D\u092F\u093E \u092E\u0947\u0902 \u0905\u0902\u0915 \u091C\u093F\u0938 \u0938\u094D\u0925\u093E\u0928 \u092A\u0930 \u0930\u0939\u0924\u093E \u0939\u0948, \u0935\u0939\u0940 \u0909\u0938\u0915\u093E \u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928 \u0924\u092F \u0915\u0930\u0924\u093E \u0939\u0948:
\u2022 \u0907\u0915\u093E\u0908 (Ones): \u0967 \u0938\u0947 \u096F \u0924\u0915 (\u0916\u0941\u0932\u0947 \u0938\u093F\u0915\u094D\u0915\u0947/\u092E\u094B\u0924\u0940)
\u2022 \u0926\u0939\u093E\u0908 (Tens): \u0967 \u0926\u0939\u093E\u0908 = \u0967\u0966 \u0907\u0915\u093E\u0908 (\u0967\u0966 \u0915\u093E \u0938\u092E\u0942\u0939)
\u2022 \u0938\u0948\u0915\u0921\u093C\u093E (Hundreds): \u0967 \u0938\u0948\u0915\u0921\u093C\u093E = \u0967\u0966\u0966
\u2022 \u0939\u091C\u093E\u0930 (Thousands): \u0967 \u0939\u091C\u093E\u0930 = \u0967\u0966\u0966\u0966
\u{1F4A1} \u0909\u0926\u093E\u0939\u0930\u0923: \u0968\u096A\u096B = \u0968 \u0938\u0948\u0915\u0921\u093C\u093E (\u0968\u0966\u0966) + \u096A \u0926\u0939\u093E\u0908 (\u096A\u0966) + \u096B \u0907\u0915\u093E\u0908 (\u096B)!`;
    }
    return `\u{1F9EE} What is Place Value?
The value of a digit based on where it sits in a number:
\u2022 Ones: 1 to 9 (single counters or \u20B91 coins)
\u2022 Tens: 1 Ten = 10 Ones (bundle of 10)
\u2022 Hundreds: 1 Hundred = 100 (10 tens)
\u2022 Thousands: 1 Thousand = 1000
\u{1F4A1} Example: 245 = 2 Hundreds (200) + 4 Tens (40) + 5 Ones (5)!`;
  }
  if (cleanMsg.includes("\u0AA6\u0AB6\u0A95\u0ACB") || cleanMsg.includes("\u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0") || cleanMsg.includes("\u0A89\u0AA7\u0ABE\u0AB0") || cleanMsg.includes("\u0909\u0927\u093E\u0930") || rawLower.includes("borrow") || rawLower.includes("borrowing") || rawLower.includes("regroup")) {
    if (lang === "gu") {
      return `\u{1F4A1} \u0AA6\u0AB6\u0A95\u0ACB \u0AB2\u0A88\u0AA8\u0AC7 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0 \u0A95\u0AB0\u0AB5\u0ABE\u0AA8\u0AC0 \u0A9C\u0ABE\u0AA6\u0AC1\u0A88 \u0AB0\u0AC0\u0AA4:
\u2022 \u0A9C\u0ACD\u0AAF\u0ABE\u0AB0\u0AC7 \u0A8F\u0A95\u0AAE\u0AA8\u0ACB \u0A89\u0AAA\u0AB0\u0AA8\u0ACB \u0A85\u0A82\u0A95 \u0AA8\u0AC0\u0A9A\u0AC7\u0AA8\u0ABE \u0A85\u0A82\u0A95 \u0A95\u0AB0\u0AA4\u0ABE\u0A82 \u0AA8\u0ABE\u0AA8\u0ACB \u0AB9\u0ACB\u0AAF (\u0AA6\u0ABE.\u0AA4. \u0AE8 \u0AAE\u0ABE\u0A82\u0AA5\u0AC0 \u0AED \u0AAC\u0ABE\u0AA6 \u0AA8 \u0AA5\u0ABE\u0AAF):
\u0AE7. \u0AA1\u0ABE\u0AAC\u0AC0 \u0AAC\u0ABE\u0A9C\u0AC1\u0AA8\u0ABE \u0AA6\u0AB6\u0A95 \u0AAA\u0ABE\u0AB8\u0AC7\u0AA5\u0AC0 \u0AE7 \u0AA6\u0AB6\u0A95 \u0A89\u0A9B\u0AC0\u0AA8\u0ACB \u0AB2\u0ACB.
\u0AE8. \u0AA6\u0AB6\u0A95\u0AAE\u0ABE\u0A82\u0AA5\u0AC0 \u0AE7 \u0A93\u0A9B\u0ACB \u0AA5\u0ABE\u0AAF \u0A9B\u0AC7, \u0A85\u0AA8\u0AC7 \u0A8F\u0A95\u0AAE\u0AAE\u0ABE\u0A82 \u0AE7\u0AE6 \u0A89\u0AAE\u0AC7\u0AB0\u0ABE\u0AAF \u0A9B\u0AC7 (\u0A9C\u0AC7\u0AA5\u0AC0 \u0AE8 \u0AAC\u0AA8\u0AC0 \u0A9C\u0ABE\u0AAF \u0AE7\u0AE8)!
\u0AE9. \u0AB9\u0AB5\u0AC7 \u0AE7\u0AE8 \u0AAE\u0ABE\u0A82\u0AA5\u0AC0 \u0AED \u0AB8\u0AB0\u0AB3\u0AA4\u0ABE\u0AA5\u0AC0 \u0AAC\u0ABE\u0AA6 \u0A95\u0AB0\u0ACB = \u0AEB! \u{1F31F}`;
    }
    if (lang === "hi") {
      return `\u{1F4A1} \u0909\u0927\u093E\u0930 \u0932\u0947\u0915\u0930 \u0918\u091F\u093E\u0935 \u0915\u0930\u0928\u0947 \u0915\u093E \u0938\u0930\u0932 \u0928\u093F\u092F\u092E:
\u2022 \u091C\u092C \u0907\u0915\u093E\u0908 \u0915\u093E \u090A\u092A\u0930 \u0915\u093E \u0905\u0902\u0915 \u0928\u0940\u091A\u0947 \u0915\u0947 \u0905\u0902\u0915 \u0938\u0947 \u091B\u094B\u091F\u093E \u0939\u094B (\u091C\u0948\u0938\u0947 \u0968 \u092E\u0947\u0902 \u0938\u0947 \u096D \u0928\u0939\u0940\u0902 \u0918\u091F \u0938\u0915\u0924\u093E):
\u0967. \u092C\u093E\u0908\u0902 \u0913\u0930 \u0926\u0939\u093E\u0908 \u0938\u0947 \u0967 \u0926\u0939\u093E\u0908 \u0909\u0927\u093E\u0930 \u0932\u0947\u0902\u0964
\u0968. \u0926\u0939\u093E\u0908 \u092E\u0947\u0902 \u0938\u0947 \u0967 \u0915\u092E \u0939\u094B \u091C\u093E\u090F\u0917\u093E, \u0914\u0930 \u0907\u0915\u093E\u0908 \u092E\u0947\u0902 \u0967\u0966 \u091C\u0941\u0921\u093C \u091C\u093E\u090F\u0902\u0917\u0947 (\u0968 \u092C\u0928 \u091C\u093E\u090F\u0917\u093E \u0967\u0968)!
\u0969. \u0905\u092C \u0967\u0968 \u092E\u0947\u0902 \u0938\u0947 \u096D \u0906\u0938\u093E\u0928\u0940 \u0938\u0947 \u0918\u091F\u093E\u090F\u0902 = \u096B! \u{1F31F}`;
    }
    return `\u{1F4A1} How to Do Subtraction with Borrowing:
\u2022 When the top Ones digit is smaller than bottom digit (e.g., 2 - 7):
1. Borrow 1 Ten from the Tens column next door.
2. Tens drops by 1, and Ones gets +10 (so 2 becomes 12)!
3. Now simply subtract: 12 - 7 = 5! \u{1F31F}`;
  }
  if (cleanMsg.includes("\u0AAD\u0ABE\u0A97\u0ABE\u0A95\u0ABE\u0AB0") || cleanMsg.includes("\u0AB5\u0AB9\u0AC7\u0A82\u0A9A") || cleanMsg.includes("\u0AAD\u0ABE\u0A97") || rawLower.includes("divide") || rawLower.includes("division")) {
    if (lang === "gu") {
      return `\u{1F3D8}\uFE0F \u0AAD\u0ABE\u0A97\u0ABE\u0A95\u0ABE\u0AB0 \u0A8F\u0A9F\u0AB2\u0AC7 \u0AB8\u0AB0\u0A96\u0AC7 \u0AAD\u0ABE\u0A97\u0AC7 \u0AB5\u0AB9\u0AC7\u0A82\u0A9A\u0AA3\u0AC0 (Equal Sharing)!
\u2022 \u0A89\u0AA6\u0ABE\u0AB9\u0AB0\u0AA3: \u0AE7\u0AEB \u0A9A\u0ACB\u0A95\u0AB2\u0AC7\u0A9F \u0AE9 \u0AAE\u0ABF\u0AA4\u0ACD\u0AB0\u0ACB\u0AAE\u0ABE\u0A82 \u0AB8\u0AB0\u0A96\u0AC0 \u0AB5\u0AB9\u0AC7\u0A82\u0A9A\u0AB5\u0AC0 \u0AB9\u0ACB\u0AAF \u0AA4\u0ACB:
\u2022 \u0AE9 \u0AA8\u0ACB \u0A98\u0AA1\u0ABF\u0AAF\u0ACB \u0AAC\u0ACB\u0AB2\u0ACB \u0A9C\u0ACD\u0AAF\u0ABE\u0A82 \u0AB8\u0AC1\u0AA7\u0AC0 \u0AE7\u0AEB \u0AA8 \u0A86\u0AB5\u0AC7: \u0AE9 \xD7 \u0AEB = \u0AE7\u0AEB!
\u2022 \u0AA4\u0AC7\u0AA5\u0AC0 \u0AA6\u0AB0\u0AC7\u0A95 \u0AAE\u0ABF\u0AA4\u0ACD\u0AB0\u0AA8\u0AC7 \u0AEB \u0A9A\u0ACB\u0A95\u0AB2\u0AC7\u0A9F \u0AAE\u0AB3\u0AB6\u0AC7 (\u0AAD\u0ABE\u0A97\u0AAB\u0AB3 = \u0AEB, \u0AB6\u0AC7\u0AB7 = \u0AE6)! \u{1F3AF}`;
    }
    if (lang === "hi") {
      return `\u{1F3D8}\uFE0F \u092D\u093E\u0917 \u092F\u093E\u0928\u0940 \u0938\u092D\u0940 \u092E\u093F\u0924\u094D\u0930\u094B\u0902 \u092E\u0947\u0902 \u092C\u0930\u093E\u092C\u0930-\u092C\u0930\u093E\u092C\u0930 \u092C\u093E\u0902\u091F\u0928\u093E (Equal Sharing)!
\u2022 \u0909\u0926\u093E\u0939\u0930\u0923: \u0967\u096B \u091A\u0949\u0915\u0932\u0947\u091F \u0969 \u092E\u093F\u0924\u094D\u0930\u094B\u0902 \u092E\u0947\u0902 \u092C\u0930\u093E\u092C\u0930 \u092C\u093E\u0902\u091F\u0928\u0940 \u0939\u094B\u0902:
\u2022 \u0969 \u0915\u093E \u092A\u0939\u093E\u0921\u093C\u093E \u092A\u0922\u093C\u0947\u0902 \u091C\u092C \u0924\u0915 \u0967\u096B \u0928 \u0906\u090F: \u0969 \xD7 \u096B = \u0967\u096B!
\u2022 \u0905\u0924\u0903 \u092A\u094D\u0930\u0924\u094D\u092F\u0947\u0915 \u092E\u093F\u0924\u094D\u0930 \u0915\u094B \u096B \u091A\u0949\u0915\u0932\u0947\u091F \u092E\u093F\u0932\u0947\u0902\u0917\u0940 (\u092D\u093E\u0917\u092B\u0932 = \u096B, \u0936\u0947\u0937\u092B\u0932 = \u0966)! \u{1F3AF}`;
    }
    return `\u{1F3D8}\uFE0F Division means Equal Sharing!
\u2022 Example: To share 15 cookies equally among 3 friends:
\u2022 Count by 3s until you reach 15: 3 \xD7 5 = 15!
\u2022 So each friend gets 5 cookies (Quotient = 5, Remainder = 0)! \u{1F3AF}`;
  }
  const tableMatch = cleanMsg.match(/(?:table of|ઘડિયો|પહાડો|પહાડા|पहाड़ा)\s*(\d+)/i) || cleanMsg.match(/(\d+)\s*(?:નો ઘડિયો|કા પહાડા|का पहाड़ा)/i);
  if (tableMatch) {
    const num = parseInt(tableMatch[1], 10);
    if (num > 0 && num <= 25) {
      let tableLines = [];
      for (let i = 1; i <= 10; i++) {
        tableLines.push(`${formatDigitsLocal(num, lang)} \xD7 ${formatDigitsLocal(i, lang)} = ${formatDigitsLocal(num * i, lang)}`);
      }
      return `\u{1F338} ${formatDigitsLocal(num, lang)} \u0AA8\u0ACB \u0A98\u0AA1\u0ABF\u0AAF\u0ACB:
` + tableLines.join("\n");
    }
  }
  return null;
}
function resolveStandardId(standardId, standardLabel) {
  const raw = String(standardId || standardLabel || "").trim().toLowerCase();
  if (raw === "balvatika" || raw.includes("balvatika") || raw.includes("\u0AAC\u0ABE\u0AB2\u0AB5\u0ABE\u0A9F\u0ABF\u0A95\u0ABE") || raw.includes("\u092C\u093E\u0932\u0935\u093E\u091F\u093F\u0915\u093E")) {
    return "balvatika";
  }
  if (raw === "1" || /\b1\b/.test(raw) || raw.includes("\u0AE7") || raw.includes("\u0967")) return "1";
  if (raw === "2" || /\b2\b/.test(raw) || raw.includes("\u0AE8") || raw.includes("\u0968")) return "2";
  if (raw === "3" || /\b3\b/.test(raw) || raw.includes("\u0AE9") || raw.includes("\u0969")) return "3";
  if (raw === "4" || /\b4\b/.test(raw) || raw.includes("\u0AEA") || raw.includes("\u096A")) return "4";
  if (raw === "5" || /\b5\b/.test(raw) || raw.includes("\u0AEB") || raw.includes("\u096B")) return "5";
  return "3";
}
function getSyllabusProfile(standardId, standardLabel) {
  const stdId = resolveStandardId(standardId, standardLabel);
  const mulDivPatterns = [
    /\bmultipl\w*/i,
    /\bdivid\w*/i,
    /\bdivision\b/i,
    /\btimes\s*table/i,
    /\bquotient\b/i,
    /ગુણાકાર/i,
    /ભાગાકાર/i,
    /ઘડિયા/i,
    /गुणा/i,
    /भागफल/i,
    /पहाड़े/i,
    /पहाडे/i,
    /आंसर आर्केड/i,
    /આન્સર આર્કેડ/i,
    /answer arcade/i,
    /flower array/i,
    /cupcake factory/i,
    /candy sharing/i,
    /division bridge/i
  ];
  const carryBorrowPatterns = [
    /\bcarry(ing)?\b/i,
    /\bborrow(ing)?\b/i,
    /\bregroup(ing)?\b/i,
    /વદ્દી/i,
    /દશકા/i,
    /દશકો/i,
    /हासिल/i,
    /उधार/i
  ];
  switch (stdId) {
    case "balvatika":
      return {
        stdId,
        allowedTopics: ["numeracy", "addition", "subtraction"],
        forbiddenTopics: ["multiplication", "division", "times tables", "carrying/regrouping", "borrowing", "numbers above 20"],
        forbiddenPatterns: [...mulDivPatterns, ...carryBorrowPatterns],
        syllabusDescription: "Balvatika: Counting & number recognition 1\u201320, before/between/after order, greater/lesser comparison, concrete addition within 10 (no carrying), and concrete take-away subtraction within 10 (no borrowing)."
      };
    case "1":
      return {
        stdId,
        allowedTopics: ["numeracy", "addition", "subtraction"],
        forbiddenTopics: ["multiplication", "division", "times tables", "carrying/regrouping", "borrowing", "numbers above 50"],
        forbiddenPatterns: [...mulDivPatterns, ...carryBorrowPatterns],
        syllabusDescription: "Class 1: Numbers 1\u201350, tens and ones place value & expansion, before/between/after, comparison, column addition within 50 WITHOUT carrying, and column subtraction within 50 WITHOUT borrowing."
      };
    case "2":
      return {
        stdId,
        allowedTopics: ["numeracy", "addition", "subtraction"],
        forbiddenTopics: ["multiplication", "division", "times tables", "numbers above 100"],
        forbiddenPatterns: [...mulDivPatterns],
        syllabusDescription: "Class 2: Numbers 1\u2013100, tens and ones place value & expanded form, sequence order & comparison, addition within 100 (with and without carrying), and subtraction within 100 (with and without borrowing)."
      };
    case "3":
      return {
        stdId,
        allowedTopics: ["numeracy", "addition", "subtraction", "multiplication", "division"],
        forbiddenTopics: ["fractions", "decimals", "remainders in division", "numbers above 1,000"],
        forbiddenPatterns: [],
        syllabusDescription: "Class 3: Numbers up to 1,000 (Ones, Tens, Hundreds), 3-digit addition with carrying, 3-digit subtraction with borrowing, 1-digit \xD7 1-digit & 2-digit \xD7 1-digit multiplication (answers within 1,000), and exact whole-number division."
      };
    case "4":
      return {
        stdId,
        allowedTopics: ["numeracy", "addition", "subtraction", "multiplication", "division"],
        forbiddenTopics: ["fractions", "decimals", "numbers above 10,000"],
        forbiddenPatterns: [],
        syllabusDescription: "Class 4: Numbers up to 10,000 (Thousands place), 4-digit addition and subtraction, multiplication up to 3-digit \xD7 1-digit (within 10,000), and exact whole-number division up to 3-digit \xF7 1-digit."
      };
    case "5":
    default:
      return {
        stdId: "5",
        allowedTopics: ["numeracy", "addition", "subtraction", "multiplication", "division"],
        forbiddenTopics: [],
        forbiddenPatterns: [],
        syllabusDescription: "Class 5: Indian place-value system up to 1,00,000 (Lakhs), large addition and subtraction within 1,00,000, multiplication up to 2-digit \xD7 2-digit, and exact whole-number division up to 2-digit \xF7 2-digit."
      };
  }
}
function buildSyllabusFallbackPlan(name, profile, cat, lang) {
  const std = profile.stdId;
  const isBalvatika = std === "balvatika";
  const isClass1 = std === "1";
  const isClass2 = std === "2";
  if (lang === "gu") {
    if (isBalvatika) {
      if (cat === "UDAYMAN") {
        return {
          studentName: name,
          category: "UDAYMAN (\u0A89\u0AA6\u0AAF\u0AAE\u0ABE\u0AA8)",
          diagnosticSummary: `${name} \u0AA8\u0AC7 \u0AE7 \u0AA5\u0AC0 \u0AE8\u0AE6 \u0AA8\u0AC0 \u0A97\u0AA3\u0AA4\u0AB0\u0AC0 \u0A85\u0AA8\u0AC7 \u0AAE\u0AC2\u0AB0\u0ACD\u0AA4 \u0AB5\u0AB8\u0ACD\u0AA4\u0AC1\u0A93 (\u0AAB\u0AB3, \u0AAE\u0AA3\u0A95\u0ABE) \u0AA6\u0ACD\u0AB5\u0ABE\u0AB0\u0ABE \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A93\u0AB3\u0A96 \u0AA6\u0ACD\u0AB0\u0AA2 \u0A95\u0AB0\u0AB5\u0ABE \u0AB5\u0ABF\u0AB6\u0AC7\u0AB7 \u0AAE\u0ABE\u0AB0\u0ACD\u0A97\u0AA6\u0AB0\u0ACD\u0AB6\u0AA8\u0AA8\u0AC0 \u0A9C\u0AB0\u0AC2\u0AB0 \u0A9B\u0AC7.`,
          actionPlan: [
            "\u0AA6\u0AC8\u0AA8\u0ABF\u0A95 \u0AE7\u0AE6 \u0AAE\u0ABF\u0AA8\u0ABF\u0A9F \u0AAB\u0AB3, \u0AB0\u0AAE\u0A95\u0AA1\u0ABE\u0A82 \u0A95\u0AC7 \u0A95\u0ABE\u0A82\u0A95\u0AB0\u0ABE \u0A97\u0AA3\u0AC0\u0AA8\u0AC7 \u0AE7 \u0AA5\u0AC0 \u0AE8\u0AE6 \u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A93\u0AB3\u0A96 \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
            "\u0AAA\u0AB9\u0AC7\u0AB2\u0ABE\u0A82\u0AA8\u0AC0, \u0AB5\u0A9A\u0ACD\u0A9A\u0AC7\u0AA8\u0AC0 \u0A85\u0AA8\u0AC7 \u0AAA\u0A9B\u0AC0\u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0AAE\u0ABE\u0A9F\u0AC7 \u0AB0\u0AAE\u0AA4 \u0AA6\u0ACD\u0AB5\u0ABE\u0AB0\u0ABE \u0AAE\u0AB9\u0ABE\u0AB5\u0AB0\u0ACB \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
            "\u0AE7\u0AE6 \u0AB8\u0AC1\u0AA7\u0AC0\u0AA8\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0A85\u0AA8\u0AC7 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0 \u0A9A\u0ABF\u0AA4\u0ACD\u0AB0\u0ACB \u0AA4\u0AA5\u0ABE \u0A86\u0A82\u0A97\u0AB3\u0AC0\u0A93 \u0AB5\u0AA1\u0AC7 \u0AB6\u0AC0\u0A96\u0AB5\u0ACB."
          ],
          recommendedActivities: ["\u0A97\u0AA3\u0ACB \u0A85\u0AA8\u0AC7 \u0AAE\u0AC7\u0AB3\u0AB5\u0ACB", "\u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A97\u0ABE\u0AA1\u0AC0", "\u0AAB\u0AB3\u0ACB \u0A96\u0ABE\u0A88 \u0A9C\u0ABE\u0A93"]
        };
      }
      if (cat === "PRAGATISHEEL") {
        return {
          studentName: name,
          category: "PRAGATISHEEL (\u0AAA\u0ACD\u0AB0\u0A97\u0AA4\u0ABF\u0AB6\u0AC0\u0AB2)",
          diagnosticSummary: `${name} \u0AE7 \u0AA5\u0AC0 \u0AE8\u0AE6 \u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A93 \u0A93\u0AB3\u0A96\u0AC7 \u0A9B\u0AC7, \u0AAA\u0AB0\u0A82\u0AA4\u0AC1 \u0AE7\u0AE6 \u0AB8\u0AC1\u0AA7\u0AC0\u0AA8\u0ABE \u0AB8\u0ABE\u0AA6\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0A85\u0AA8\u0AC7 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AAE\u0ABE\u0A82 \u0AB5\u0AA7\u0AC1 \u0A9A\u0ACB\u0A95\u0AB8\u0ABE\u0A88 \u0AB2\u0ABE\u0AB5\u0AB5\u0ABE\u0AA8\u0AC0 \u0A9C\u0AB0\u0AC2\u0AB0 \u0A9B\u0AC7.`,
          actionPlan: [
            "\u0AA4\u0ACD\u0AB0\u0ABE\u0A9C\u0AB5\u0ABE \u0A85\u0AA8\u0AC7 \u0A9A\u0ABF\u0AA4\u0ACD\u0AB0\u0ACB\u0AA8\u0AC0 \u0AAE\u0AA6\u0AA6\u0AA5\u0AC0 \u0AA8\u0ABE\u0AA8\u0AC0-\u0AAE\u0ACB\u0A9F\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0AA8\u0AC0 \u0AA4\u0AC1\u0AB2\u0AA8\u0ABE\u0AA8\u0ACB \u0AAE\u0AB9\u0ABE\u0AB5\u0AB0\u0ACB \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
            "\u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0AB0\u0AC7\u0A96\u0ABE \u0AAA\u0AB0 \u0A86\u0A97\u0AB3 \u0A85\u0AA8\u0AC7 \u0AAA\u0ABE\u0A9B\u0AB3 \u0A95\u0AC2\u0AA6\u0AC0\u0AA8\u0AC7 \u0AE7\u0AE6 \u0AB8\u0AC1\u0AA7\u0AC0\u0AA8\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE-\u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0 \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
            "\u0AB0\u0ACB\u0A9C\u0ABF\u0A82\u0AA6\u0ABE \u0A9C\u0AC0\u0AB5\u0AA8\u0AA8\u0AC0 \u0AB5\u0AB8\u0ACD\u0AA4\u0AC1\u0A93 \u0A89\u0AAE\u0AC7\u0AB0\u0AC0\u0AA8\u0AC7 \u0A85\u0AA8\u0AC7 \u0A93\u0A9B\u0AC0 \u0A95\u0AB0\u0AC0\u0AA8\u0AC7 \u0AAA\u0ACD\u0AB0\u0AA4\u0ACD\u0AAF\u0A95\u0ACD\u0AB7 \u0AAE\u0AB9\u0ABE\u0AB5\u0AB0\u0ACB \u0A86\u0AAA\u0ACB."
          ],
          recommendedActivities: ["\u0AA6\u0AC7\u0AA1\u0A95\u0ABE \u0A95\u0AC2\u0AA6\u0A95\u0ACB", "\u0AAA\u0ABE\u0A9B\u0AB3 \u0A95\u0AC2\u0AA6\u0A95\u0ACB", "\u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A95\u0ABE\u0AB0\u0ACD\u0AAF\u0AB6\u0ABE\u0AB3\u0ABE"]
        };
      }
      return {
        studentName: name,
        category: "NIPUN (\u0AA8\u0ABF\u0AAA\u0AC1\u0AA3)",
        diagnosticSummary: `${name} \u0A8F \u0AAC\u0ABE\u0AB2\u0AB5\u0ABE\u0A9F\u0ABF\u0A95\u0ABE\u0AA8\u0ABE \u0AA4\u0AAE\u0ABE\u0AAE \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A9C\u0ACD\u0A9E\u0ABE\u0AA8 (\u0AE7-\u0AE8\u0AE6) \u0A85\u0AA8\u0AC7 \u0AE7\u0AE6 \u0AB8\u0AC1\u0AA7\u0AC0\u0AA8\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE-\u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AA8\u0ABE \u0AB2\u0A95\u0ACD\u0AB7\u0ACD\u0AAF\u0ACB \u0AB6\u0ACD\u0AB0\u0AC7\u0AB7\u0ACD\u0AA0 \u0AB0\u0AC0\u0AA4\u0AC7 \u0AB8\u0ABF\u0AA6\u0ACD\u0AA7 \u0A95\u0AB0\u0ACD\u0AAF\u0ABE \u0A9B\u0AC7.`,
        actionPlan: [
          "\u0AB5\u0AB0\u0ACD\u0A97\u0AA8\u0ABE \u0A85\u0AA8\u0ACD\u0AAF \u0AAE\u0ABF\u0AA4\u0ACD\u0AB0\u0ACB\u0AA8\u0AC7 \u0A97\u0AA3\u0AA4\u0AB0\u0AC0\u0AA8\u0AC0 \u0AB0\u0AAE\u0AA4\u0ACB\u0AAE\u0ABE\u0A82 \u0AAE\u0AA6\u0AA6 \u0A95\u0AB0\u0AB5\u0ABE \u0AAA\u0ACD\u0AB0\u0ACB\u0AA4\u0ACD\u0AB8\u0ABE\u0AB9\u0ABF\u0AA4 \u0A95\u0AB0\u0ACB.",
          "\u0AE7 \u0AA5\u0AC0 \u0AE8\u0AE6 \u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A95\u0ACD\u0AB0\u0AAE \u0A85\u0AA8\u0AC7 \u0AA4\u0AC1\u0AB2\u0AA8\u0ABE\u0AA8\u0ABE \u0AAE\u0A9C\u0AC7\u0AA6\u0ABE\u0AB0 \u0A95\u0ACB\u0AAF\u0AA1\u0ABE \u0A86\u0AAA\u0ACB.",
          "\u0AE7\u0AE6 \u0AB8\u0AC1\u0AA7\u0AC0\u0AA8\u0ABE \u0AAE\u0ACC\u0A96\u0ABF\u0A95 \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0A85\u0AA8\u0AC7 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AA8\u0AC0 \u0AB0\u0AAE\u0AA4\u0ACB \u0AB0\u0AAE\u0ABE\u0AA1\u0ACB."
        ],
        recommendedActivities: ["\u0A97\u0AA3\u0ACB \u0A85\u0AA8\u0AC7 \u0AAE\u0AC7\u0AB3\u0AB5\u0ACB", "\u0AA6\u0AC7\u0AA1\u0A95\u0ABE \u0A95\u0AC2\u0AA6\u0A95\u0ACB", "\u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0AA4\u0ABF\u0A9C\u0ACB\u0AB0\u0AC0 \u0AA4\u0ABE\u0AB3\u0AC1\u0A82"]
      };
    }
    if (isClass1) {
      if (cat === "UDAYMAN") {
        return {
          studentName: name,
          category: "UDAYMAN (\u0A89\u0AA6\u0AAF\u0AAE\u0ABE\u0AA8)",
          diagnosticSummary: `${name} \u0AA8\u0AC7 \u0AE7 \u0AA5\u0AC0 \u0AEB\u0AE6 \u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A93, \u0A8F\u0A95\u0AAE-\u0AA6\u0AB6\u0A95\u0AA8\u0AC0 \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0A95\u0ABF\u0A82\u0AAE\u0AA4 \u0A85\u0AA8\u0AC7 \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0-\u0AA6\u0AB6\u0A95\u0ABE \u0AB5\u0A97\u0AB0\u0AA8\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE-\u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AAE\u0ABE\u0A82 \u0AAA\u0ABE\u0AAF\u0ABE\u0AA8\u0ABE \u0AB8\u0AB9\u0ABE\u0AB0\u0ABE\u0AA8\u0AC0 \u0A9C\u0AB0\u0AC2\u0AB0 \u0A9B\u0AC7.`,
          actionPlan: [
            "\u0AAE\u0AA3\u0A95\u0ABE \u0A98\u0ACB\u0AA1\u0AC0 \u0A85\u0AA8\u0AC7 \u0AE7\u0AE6-\u0AE7\u0AE6 \u0AA8\u0ABE \u0A9C\u0AC2\u0AA5 \u0AAC\u0AA8\u0ABE\u0AB5\u0AC0\u0AA8\u0AC7 \u0AE7 \u0AA5\u0AC0 \u0AEB\u0AE6 \u0AB8\u0AC1\u0AA7\u0AC0 \u0A8F\u0A95\u0AAE \u0A85\u0AA8\u0AC7 \u0AA6\u0AB6\u0A95\u0AA8\u0AC0 \u0AB8\u0AAE\u0A9C \u0AAA\u0ABE\u0A95\u0AC0 \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
            "\u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0AB0\u0AC7\u0A96\u0ABE \u0AAA\u0AB0 \u0A86\u0A97\u0AB3 \u0A85\u0AA8\u0AC7 \u0AAA\u0ABE\u0A9B\u0AB3 \u0A95\u0AC2\u0AA6\u0AC0\u0AA8\u0AC7 \u0AB8\u0ABE\u0AA6\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0AA4\u0AA5\u0ABE \u0AB8\u0ABE\u0AA6\u0AC0 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0 \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
            "\u0AA8\u0ABF\u0AAA\u0AC1\u0AA3 \u0AB8\u0AB9\u0AAA\u0ABE\u0AA0\u0AC0 \u0AB8\u0ABE\u0AA5\u0AC7 \u0AAE\u0ABF\u0AA4\u0ACD\u0AB0 \u0A9C\u0ACB\u0AA1\u0AC0 \u0AAC\u0AA8\u0ABE\u0AB5\u0AC0 \u0AE7 \u0AA5\u0AC0 \u0AEB\u0AE6 \u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A93\u0AB3\u0A96\u0AA8\u0AC0 \u0AB0\u0AAE\u0AA4\u0ACB \u0AB0\u0AAE\u0ABE\u0AA1\u0ACB."
          ],
          recommendedActivities: ["\u0A97\u0AA3\u0ACB \u0A85\u0AA8\u0AC7 \u0AAE\u0AC7\u0AB3\u0AB5\u0ACB", "\u0AA6\u0AC7\u0AA1\u0A95\u0ABE \u0A95\u0AC2\u0AA6\u0A95\u0ACB", "\u0AAB\u0AB3\u0ACB \u0A96\u0ABE\u0A88 \u0A9C\u0ABE\u0A93"]
        };
      }
      if (cat === "PRAGATISHEEL") {
        return {
          studentName: name,
          category: "PRAGATISHEEL (\u0AAA\u0ACD\u0AB0\u0A97\u0AA4\u0ABF\u0AB6\u0AC0\u0AB2)",
          diagnosticSummary: `${name} \u0AE7 \u0AA5\u0AC0 \u0AEB\u0AE6 \u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A93 \u0A9C\u0ABE\u0AA3\u0AC7 \u0A9B\u0AC7, \u0AAA\u0AB0\u0A82\u0AA4\u0AC1 \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0 \u0AB5\u0A97\u0AB0\u0AA8\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE, \u0AA6\u0AB6\u0A95\u0ABE \u0AB5\u0A97\u0AB0\u0AA8\u0AC0 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0 \u0A85\u0AA8\u0AC7 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0AB5\u0ABF\u0AB8\u0ACD\u0AA4\u0AB0\u0AA3\u0AAE\u0ABE\u0A82 \u0A9A\u0ACB\u0A95\u0AB8\u0ABE\u0A88 \u0AB5\u0AA7\u0ABE\u0AB0\u0AB5\u0ABE\u0AA8\u0AC0 \u0A9C\u0AB0\u0AC2\u0AB0 \u0A9B\u0AC7.`,
          actionPlan: [
            "\u0AE8-\u0A85\u0A82\u0A95\u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A93\u0AA8\u0AC7 \u0AA6\u0AB6\u0A95 \u0A85\u0AA8\u0AC7 \u0A8F\u0A95\u0AAE\u0AAE\u0ABE\u0A82 \u0AB5\u0ABF\u0AB8\u0ACD\u0AA4\u0AC3\u0AA4 (\u0A9C\u0AC7\u0AAE \u0A95\u0AC7 \u0AE9\u0AEA = \u0AE9\u0AE6 + \u0AEA) \u0AB2\u0A96\u0AB5\u0ABE\u0AA8\u0ACB \u0AA6\u0AC8\u0AA8\u0ABF\u0A95 \u0AAE\u0AB9\u0ABE\u0AB5\u0AB0\u0ACB \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
            "\u0A8F\u0A95\u0AAE \u0AA8\u0AC0\u0A9A\u0AC7 \u0A8F\u0A95\u0AAE \u0A85\u0AA8\u0AC7 \u0AA6\u0AB6\u0A95 \u0AA8\u0AC0\u0A9A\u0AC7 \u0AA6\u0AB6\u0A95 \u0A97\u0ACB\u0AA0\u0AB5\u0AC0\u0AA8\u0AC7 \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0 \u0AB5\u0A97\u0AB0\u0AA8\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0A85\u0AA8\u0AC7 \u0AA6\u0AB6\u0A95\u0ABE \u0AB5\u0A97\u0AB0\u0AA8\u0AC0 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0 \u0AB6\u0AC0\u0A96\u0AB5\u0ACB.",
            "\u0AE7 \u0AA5\u0AC0 \u0AEB\u0AE6 \u0AA8\u0AC0 \u0AB5\u0A9A\u0ACD\u0A9A\u0AC7\u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A93\u0AA8\u0AC0 \u0AA4\u0AC1\u0AB2\u0AA8\u0ABE \u0A85\u0AA8\u0AC7 \u0A95\u0ACD\u0AB0\u0AAE \u0A97\u0ACB\u0AA0\u0AB5\u0AA3\u0AC0\u0AA8\u0AC0 \u0AAA\u0ACD\u0AB0\u0AB5\u0AC3\u0AA4\u0ACD\u0AA4\u0ABF \u0A95\u0AB0\u0ABE\u0AB5\u0ACB."
          ],
          recommendedActivities: ["\u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A97\u0ABE\u0AA1\u0AC0", "\u0A9C\u0ABE\u0AA6\u0AC1\u0A88 \u0A9C\u0ACB\u0AA1\u0ABE\u0AA3", "\u0AAA\u0ABE\u0A9B\u0AB3 \u0A95\u0AC2\u0AA6\u0A95\u0ACB"]
        };
      }
      return {
        studentName: name,
        category: "NIPUN (\u0AA8\u0ABF\u0AAA\u0AC1\u0AA3)",
        diagnosticSummary: `${name} \u0A8F \u0AA7\u0ACB\u0AB0\u0AA3 \u0AE7 \u0AA8\u0ABE \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A9C\u0ACD\u0A9E\u0ABE\u0AA8 (\u0AE7-\u0AEB\u0AE6), \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0A95\u0ABF\u0A82\u0AAE\u0AA4 \u0A85\u0AA8\u0AC7 \u0AB8\u0ABE\u0AA6\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE-\u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AAE\u0ABE\u0A82 \u0AB6\u0ACD\u0AB0\u0AC7\u0AB7\u0ACD\u0AA0 \u0AA8\u0ABF\u0AAA\u0AC1\u0AA3\u0AA4\u0ABE \u0AAE\u0AC7\u0AB3\u0AB5\u0AC0 \u0A9B\u0AC7.`,
        actionPlan: [
          "\u0AB5\u0AB0\u0ACD\u0A97\u0AAE\u0ABE\u0A82 \u0A97\u0AA3\u0ABF\u0AA4 \u0AAE\u0ABF\u0AA4\u0ACD\u0AB0 \u0AAC\u0AA8\u0ABE\u0AB5\u0AC0 \u0A85\u0AA8\u0ACD\u0AAF \u0AB5\u0ABF\u0AA6\u0ACD\u0AAF\u0ABE\u0AB0\u0ACD\u0AA5\u0AC0\u0A93\u0AA8\u0AC7 \u0AE7 \u0AA5\u0AC0 \u0AEB\u0AE6 \u0AA8\u0ABE \u0AA6\u0ABE\u0A96\u0AB2\u0ABE\u0AAE\u0ABE\u0A82 \u0AAE\u0AA6\u0AA6 \u0A95\u0AB0\u0AB5\u0ABE \u0AAA\u0ACD\u0AB0\u0AC7\u0AB0\u0ABF\u0AA4 \u0A95\u0AB0\u0ACB.",
          "\u0AEB\u0AE6 \u0AB8\u0AC1\u0AA7\u0AC0\u0AA8\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0A85\u0AA8\u0AC7 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AA8\u0ABE \u0AB0\u0ACB\u0A9C\u0ABF\u0A82\u0AA6\u0ABE \u0AB5\u0ACD\u0AAF\u0AB5\u0AB9\u0ABE\u0AB0\u0ABF\u0A95 \u0A95\u0ACB\u0AAF\u0AA1\u0ABE \u0A86\u0AAA\u0ACB.",
          "\u0A96\u0AC2\u0A9F\u0AA4\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0AB6\u0ACB\u0AA7\u0AB5\u0ABE\u0AA8\u0AC0 \u0A85\u0AA8\u0AC7 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A95\u0ACD\u0AB0\u0AAE\u0AA8\u0AC0 \u0A9D\u0AA1\u0AAA\u0AC0 \u0AB0\u0AAE\u0AA4\u0ACB \u0A95\u0AB0\u0ABE\u0AB5\u0ACB."
        ],
        recommendedActivities: ["\u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A95\u0ABE\u0AB0\u0ACD\u0AAF\u0AB6\u0ABE\u0AB3\u0ABE", "\u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0AA4\u0ABF\u0A9C\u0ACB\u0AB0\u0AC0 \u0AA4\u0ABE\u0AB3\u0AC1\u0A82", "\u0AAA\u0ABE\u0A9B\u0AB3 \u0A95\u0AC2\u0AA6\u0A95\u0ACB"]
      };
    }
    if (isClass2) {
      if (cat === "UDAYMAN") {
        return {
          studentName: name,
          category: "UDAYMAN (\u0A89\u0AA6\u0AAF\u0AAE\u0ABE\u0AA8)",
          diagnosticSummary: `${name} \u0AA8\u0AC7 \u0AE7 \u0AA5\u0AC0 \u0AE7\u0AE6\u0AE6 \u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A93, \u0A8F\u0A95\u0AAE-\u0AA6\u0AB6\u0A95\u0AA8\u0AC0 \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0A95\u0ABF\u0A82\u0AAE\u0AA4 \u0A85\u0AA8\u0AC7 \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE-\u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AA8\u0AC0 \u0AB8\u0A82\u0A95\u0AB2\u0ACD\u0AAA\u0AA8\u0ABE \u0AA6\u0ACD\u0AB0\u0AA2 \u0A95\u0AB0\u0AB5\u0ABE \u0AB5\u0ABF\u0AB6\u0AC7\u0AB7 \u0AAE\u0ABE\u0AB0\u0ACD\u0A97\u0AA6\u0AB0\u0ACD\u0AB6\u0AA8\u0AA8\u0AC0 \u0A9C\u0AB0\u0AC2\u0AB0 \u0A9B\u0AC7.`,
          actionPlan: [
            "\u0AAE\u0AA3\u0A95\u0ABE \u0A98\u0ACB\u0AA1\u0AC0 \u0A85\u0AA8\u0AC7 \u0AE7\u0AE6-\u0AE7\u0AE6 \u0AA8\u0ABE \u0A9C\u0AC2\u0AA5 \u0AB5\u0AA1\u0AC7 \u0AE7 \u0AA5\u0AC0 \u0AE7\u0AE6\u0AE6 \u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A93\u0AA8\u0AC1\u0A82 \u0AB5\u0ABF\u0AB8\u0ACD\u0AA4\u0AC3\u0AA4 \u0AB8\u0ACD\u0AB5\u0AB0\u0AC2\u0AAA \u0AB6\u0AC0\u0A96\u0AB5\u0ACB.",
            "\u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0AB0\u0AC7\u0A96\u0ABE \u0AAA\u0AB0 \u0A86\u0A97\u0AB3 \u0A85\u0AA8\u0AC7 \u0AAA\u0ABE\u0A9B\u0AB3 \u0A95\u0AC2\u0AA6\u0AC0\u0AA8\u0AC7 \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0A85\u0AA8\u0AC7 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AA8\u0ACB \u0AAA\u0ACD\u0AB0\u0AA4\u0ACD\u0AAF\u0A95\u0ACD\u0AB7 \u0AAE\u0AB9\u0ABE\u0AB5\u0AB0\u0ACB \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
            "\u0A8F\u0A95\u0AAE \u0A85\u0AA8\u0AC7 \u0AA6\u0AB6\u0A95\u0AA8\u0AC7 \u0A85\u0AB2\u0A97 \u0AB0\u0A82\u0A97\u0AA5\u0AC0 \u0AB2\u0A96\u0AC0\u0AA8\u0AC7 \u0AAA\u0ABE\u0AAF\u0ABE\u0AA8\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE-\u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0 \u0A95\u0AB0\u0ABE\u0AB5\u0ACB."
          ],
          recommendedActivities: ["\u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A97\u0ABE\u0AA1\u0AC0", "\u0AA6\u0AC7\u0AA1\u0A95\u0ABE \u0A95\u0AC2\u0AA6\u0A95\u0ACB", "\u0AAB\u0AB3\u0ACB \u0A96\u0ABE\u0A88 \u0A9C\u0ABE\u0A93"]
        };
      }
      if (cat === "PRAGATISHEEL") {
        return {
          studentName: name,
          category: "PRAGATISHEEL (\u0AAA\u0ACD\u0AB0\u0A97\u0AA4\u0ABF\u0AB6\u0AC0\u0AB2)",
          diagnosticSummary: `${name} \u0AE7 \u0AA5\u0AC0 \u0AE7\u0AE6\u0AE6 \u0AA8\u0AC0 \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A93 \u0AB8\u0AAE\u0A9C\u0AC7 \u0A9B\u0AC7, \u0AAA\u0AB0\u0A82\u0AA4\u0AC1 \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0\u0AB5\u0ABE\u0AB3\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0A85\u0AA8\u0AC7 \u0AA6\u0AB6\u0A95\u0ABE\u0AB5\u0ABE\u0AB3\u0AC0 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AAE\u0ABE\u0A82 \u0AB5\u0AA7\u0AC1 \u0A9A\u0ACB\u0A95\u0AB8\u0ABE\u0A88 \u0A9C\u0AB0\u0AC2\u0AB0\u0AC0 \u0A9B\u0AC7.`,
          actionPlan: [
            "\u0A8F\u0A95\u0AAE \u0A85\u0AA8\u0AC7 \u0AA6\u0AB6\u0A95\u0AA8\u0AC7 \u0A85\u0AB2\u0A97 \u0AB0\u0A82\u0A97\u0AA5\u0AC0 \u0AA6\u0AB0\u0ACD\u0AB6\u0ABE\u0AB5\u0AC0 \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0\u0AB5\u0ABE\u0AB3\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE (\u0AE7\u0AE6\u0AE6 \u0AB8\u0AC1\u0AA7\u0AC0) \u0AA8\u0ACB \u0AAE\u0AB9\u0ABE\u0AB5\u0AB0\u0ACB \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
            "\u0AE7 \u0AA6\u0AB6\u0A95 = \u0AE7\u0AE6 \u0A8F\u0A95\u0AAE\u0AA8\u0AC0 \u0AB8\u0AAE\u0A9C \u0A86\u0AAA\u0AC0 \u0AA6\u0AB6\u0A95\u0ABE\u0AB5\u0ABE\u0AB3\u0AC0 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AA8\u0ACB \u0A95\u0ACD\u0AB0\u0AAE\u0AB6\u0A83 \u0A85\u0AAD\u0ACD\u0AAF\u0ABE\u0AB8 \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
            "\u0AE7\u0AE6\u0AE6 \u0AB8\u0AC1\u0AA7\u0AC0\u0AA8\u0ABE \u0AB0\u0ACB\u0A9C\u0ABF\u0A82\u0AA6\u0ABE \u0A9C\u0AC0\u0AB5\u0AA8 \u0A86\u0AA7\u0ABE\u0AB0\u0ABF\u0AA4 \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0A85\u0AA8\u0AC7 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AA8\u0ABE \u0AB6\u0ABE\u0AAC\u0ACD\u0AA6\u0ABF\u0A95 \u0A95\u0ACB\u0AAF\u0AA1\u0ABE \u0A86\u0AAA\u0ACB."
          ],
          recommendedActivities: ["\u0A9C\u0ABE\u0AA6\u0AC1\u0A88 \u0A9C\u0ACB\u0AA1\u0ABE\u0AA3", "\u0AA6\u0AB6\u0A95 \u0A9B\u0AC2\u0A9F\u0ABE \u0A95\u0AB0\u0AB5\u0ABE\u0AA8\u0AC0 \u0AB0\u0AC0\u0AA4", "\u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0AA4\u0ABF\u0A9C\u0ACB\u0AB0\u0AC0 \u0AA4\u0ABE\u0AB3\u0AC1\u0A82"]
        };
      }
      return {
        studentName: name,
        category: "NIPUN (\u0AA8\u0ABF\u0AAA\u0AC1\u0AA3)",
        diagnosticSummary: `${name} \u0A8F \u0AA7\u0ACB\u0AB0\u0AA3 \u0AE8 \u0AA8\u0ABE \u0AE7 \u0AA5\u0AC0 \u0AE7\u0AE6\u0AE6 \u0AA8\u0ABE \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A9C\u0ACD\u0A9E\u0ABE\u0AA8 \u0AA4\u0AA5\u0ABE \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0-\u0AA6\u0AB6\u0A95\u0ABE\u0AB5\u0ABE\u0AB3\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE-\u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AAE\u0ABE\u0A82 \u0AB6\u0ACD\u0AB0\u0AC7\u0AB7\u0ACD\u0AA0 \u0AA8\u0ABF\u0AAA\u0AC1\u0AA3\u0AA4\u0ABE \u0AB9\u0ABE\u0A82\u0AB8\u0AB2 \u0A95\u0AB0\u0AC0 \u0A9B\u0AC7.`,
        actionPlan: [
          "\u0AB5\u0AB0\u0ACD\u0A97\u0AAE\u0ABE\u0A82 \u0A97\u0AA3\u0ABF\u0AA4 \u0AB8\u0AB9\u0ABE\u0AAF\u0A95 \u0AAC\u0AA8\u0ABE\u0AB5\u0AC0 \u0AB8\u0AB9\u0AAA\u0ABE\u0AA0\u0AC0\u0A93\u0AA8\u0AC7 \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0 \u0A85\u0AA8\u0AC7 \u0AA6\u0AB6\u0A95\u0ABE \u0AB8\u0AAE\u0A9C\u0ABE\u0AB5\u0AB5\u0ABE \u0AAA\u0ACD\u0AB0\u0ACB\u0AA4\u0ACD\u0AB8\u0ABE\u0AB9\u0ABF\u0AA4 \u0A95\u0AB0\u0ACB.",
          "\u0AE7\u0AE6\u0AE6 \u0AB8\u0AC1\u0AA7\u0AC0\u0AA8\u0ABE \u0AAC\u0AC7 \u0AAA\u0A97\u0AA5\u0ABF\u0AAF\u0ABE\u0A82\u0AB5\u0ABE\u0AB3\u0ABE \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0A85\u0AA8\u0AC7 \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AA8\u0ABE \u0A95\u0ACB\u0AAF\u0AA1\u0ABE \u0A86\u0AAA\u0ACB.",
          "\u0AAE\u0ABE\u0AA8\u0AB8\u0ABF\u0A95 \u0A97\u0AA3\u0AA4\u0AB0\u0AC0 \u0A85\u0AA8\u0AC7 \u0A96\u0AC2\u0A9F\u0AA4\u0ABE \u0A85\u0A82\u0A95\u0ACB \u0AB6\u0ACB\u0AA7\u0AB5\u0ABE\u0AA8\u0AC0 \u0AAA\u0ACD\u0AB0\u0AB5\u0AC3\u0AA4\u0ACD\u0AA4\u0ABF \u0A95\u0AB0\u0ABE\u0AB5\u0ACB."
        ],
        recommendedActivities: ["\u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A95\u0ABE\u0AB0\u0ACD\u0AAF\u0AB6\u0ABE\u0AB3\u0ABE", "\u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0AA4\u0ABF\u0A9C\u0ACB\u0AB0\u0AC0 \u0AA4\u0ABE\u0AB3\u0AC1\u0A82", "\u0AA6\u0AB6\u0A95 \u0A9B\u0AC2\u0A9F\u0ABE \u0A95\u0AB0\u0AB5\u0ABE\u0AA8\u0AC0 \u0AB0\u0AC0\u0AA4"]
      };
    }
    if (cat === "UDAYMAN") {
      return {
        studentName: name,
        category: "UDAYMAN (\u0A89\u0AA6\u0AAF\u0AAE\u0ABE\u0AA8)",
        diagnosticSummary: `${name} \u0AA8\u0AC7 \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0A95\u0ABF\u0A82\u0AAE\u0AA4 \u0AA4\u0AA5\u0ABE \u0A9A\u0ABE\u0AB0\u0AC7\u0AAF \u0AAE\u0AC2\u0AB3\u0AAD\u0AC2\u0AA4 \u0A95\u0ACD\u0AB0\u0ABF\u0AAF\u0ABE\u0A93 (\u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE, \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0, \u0A97\u0AC1\u0AA3\u0ABE\u0A95\u0ABE\u0AB0, \u0AAD\u0ABE\u0A97\u0ABE\u0A95\u0ABE\u0AB0) \u0AA8\u0AC0 \u0AAA\u0ABE\u0AAF\u0ABE\u0AA8\u0AC0 \u0AB8\u0AAE\u0A9C \u0AA6\u0ACD\u0AB0\u0AA2 \u0A95\u0AB0\u0AB5\u0ABE \u0AB5\u0ABF\u0AB6\u0AC7\u0AB7 \u0AAE\u0ABE\u0AB0\u0ACD\u0A97\u0AA6\u0AB0\u0ACD\u0AB6\u0AA8\u0AA8\u0AC0 \u0A9C\u0AB0\u0AC2\u0AB0 \u0A9B\u0AC7.`,
        actionPlan: [
          "\u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0A95\u0ABF\u0A82\u0AAE\u0AA4 \u0A9A\u0ABE\u0AB0\u0ACD\u0A9F \u0AA6\u0ACD\u0AB5\u0ABE\u0AB0\u0ABE \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A93\u0AA8\u0AC1\u0A82 \u0AB5\u0ABF\u0AB8\u0ACD\u0AA4\u0AC3\u0AA4 \u0AB8\u0ACD\u0AB5\u0AB0\u0AC2\u0AAA \u0A85\u0AA8\u0AC7 \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE-\u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0\u0AA8\u0ACB \u0AA6\u0AC8\u0AA8\u0ABF\u0A95 \u0AAE\u0AB9\u0ABE\u0AB5\u0AB0\u0ACB \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
          "\u0AB8\u0AB0\u0A96\u0ABE \u0A9C\u0AC2\u0AA5 \u0A85\u0AA8\u0AC7 \u0AB9\u0ABE\u0AB0-\u0AB8\u0ACD\u0AA4\u0A82\u0AAD \u0AA6\u0ACD\u0AB5\u0ABE\u0AB0\u0ABE \u0A97\u0AC1\u0AA3\u0ABE\u0A95\u0ABE\u0AB0\u0AA8\u0AC0 \u0AB8\u0A82\u0A95\u0AB2\u0ACD\u0AAA\u0AA8\u0ABE \u0AB8\u0ACD\u0AAA\u0AB7\u0ACD\u0A9F \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
          "\u0AB5\u0AB8\u0ACD\u0AA4\u0AC1\u0A93\u0AA8\u0AC0 \u0AB8\u0AB0\u0A96\u0AC0 \u0AB5\u0AB9\u0AC7\u0A82\u0A9A\u0AA3\u0AC0 \u0AA6\u0ACD\u0AB5\u0ABE\u0AB0\u0ABE \u0AAD\u0ABE\u0A97\u0ABE\u0A95\u0ABE\u0AB0\u0AA8\u0AC0 \u0AAA\u0ACD\u0AB0\u0AA4\u0ACD\u0AAF\u0A95\u0ACD\u0AB7 \u0AB8\u0AAE\u0A9C \u0A86\u0AAA\u0ACB."
        ],
        recommendedActivities: ["\u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE \u0A95\u0ABE\u0AB0\u0ACD\u0AAF\u0AB6\u0ABE\u0AB3\u0ABE", "\u0AAB\u0AC2\u0AB2\u0ACB\u0AA8\u0AC0 \u0AB8\u0AAE\u0ABE\u0AA8 \u0AB9\u0ABE\u0AB0", "\u0A9A\u0ACB\u0A95\u0AB2\u0AC7\u0A9F \u0AB5\u0AB9\u0AC7\u0A82\u0A9A\u0AA3\u0AC0"]
      };
    }
    if (cat === "PRAGATISHEEL") {
      return {
        studentName: name,
        category: "PRAGATISHEEL (\u0AAA\u0ACD\u0AB0\u0A97\u0AA4\u0ABF\u0AB6\u0AC0\u0AB2)",
        diagnosticSummary: `${name} \u0AAA\u0ABE\u0AAF\u0ABE\u0AA8\u0AC0 \u0A97\u0AA3\u0AA4\u0AB0\u0AC0 \u0A9C\u0ABE\u0AA3\u0AC7 \u0A9B\u0AC7, \u0AAA\u0AB0\u0A82\u0AA4\u0AC1 \u0AB5\u0AA6\u0ACD\u0AA6\u0AC0-\u0AA6\u0AB6\u0A95\u0ABE\u0AB5\u0ABE\u0AB3\u0ABE \u0AA6\u0ABE\u0A96\u0AB2\u0ABE \u0AA4\u0AC7\u0AAE\u0A9C \u0A97\u0AC1\u0AA3\u0ABE\u0A95\u0ABE\u0AB0 \u0A85\u0AA8\u0AC7 \u0AAD\u0ABE\u0A97\u0ABE\u0A95\u0ABE\u0AB0\u0AAE\u0ABE\u0A82 \u0A9A\u0ACB\u0A95\u0AB8\u0ABE\u0A88 \u0AB5\u0AA7\u0ABE\u0AB0\u0AB5\u0ABE\u0AA8\u0AC0 \u0A9C\u0AB0\u0AC2\u0AB0 \u0A9B\u0AC7.`,
        actionPlan: [
          "\u0AB5\u0AA6\u0ACD\u0AA6\u0AC0 \u0A85\u0AA8\u0AC7 \u0AA6\u0AB6\u0A95\u0ABE\u0AB5\u0ABE\u0AB3\u0ABE \u0AA6\u0ABE\u0A96\u0AB2\u0ABE\u0A93\u0AAE\u0ABE\u0A82 \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0A95\u0ABF\u0A82\u0AAE\u0AA4 \u0AAA\u0ACD\u0AB0\u0AAE\u0ABE\u0AA3\u0AC7 \u0A97\u0ACB\u0AA0\u0AB5\u0AA3\u0AC0\u0AA8\u0ACB \u0AAE\u0AB9\u0ABE\u0AB5\u0AB0\u0ACB \u0A95\u0AB0\u0ABE\u0AB5\u0ACB.",
          "\u0A98\u0AA1\u0ABF\u0AAF\u0ABE \u0A85\u0AA8\u0AC7 \u0A9C\u0AC2\u0AA5 \u0A97\u0AA3\u0AA4\u0AB0\u0AC0 \u0AA6\u0ACD\u0AB5\u0ABE\u0AB0\u0ABE \u0A97\u0AC1\u0AA3\u0ABE\u0A95\u0ABE\u0AB0 \u0A85\u0AA8\u0AC7 \u0AA8\u0ABF\u0A83\u0AB6\u0AC7\u0AB7 \u0AAD\u0ABE\u0A97\u0ABE\u0A95\u0ABE\u0AB0\u0AA8\u0AC0 \u0A9D\u0AA1\u0AAA \u0AB5\u0AA7\u0ABE\u0AB0\u0ACB.",
          "\u0AB0\u0ACB\u0A9C\u0AAC\u0AB0\u0ACB\u0A9C\u0AA8\u0ABE \u0AB5\u0ACD\u0AAF\u0AB5\u0AB9\u0ABE\u0AB0\u0ABF\u0A95 \u0A95\u0ACB\u0AAF\u0AA1\u0ABE\u0A93 \u0A89\u0A95\u0AC7\u0AB2\u0AB5\u0ABE\u0AA8\u0AC0 \u0AA8\u0ABF\u0AAF\u0AAE\u0ABF\u0AA4 \u0AA4\u0A95 \u0A86\u0AAA\u0ACB."
        ],
        recommendedActivities: ["\u0A95\u0AAA\u0A95\u0AC7\u0A95 \u0AAB\u0AC7\u0A95\u0ACD\u0A9F\u0AB0\u0AC0", "\u0AAA\u0ACD\u0AB0\u0ABE\u0AA3\u0AC0\u0A93\u0AA8\u0AC0 \u0AB8\u0AAB\u0ABE\u0AB0\u0AC0", "\u0AA6\u0AB6\u0A95 \u0A9B\u0AC2\u0A9F\u0ABE \u0A95\u0AB0\u0AB5\u0ABE\u0AA8\u0AC0 \u0AB0\u0AC0\u0AA4"]
      };
    }
    return {
      studentName: name,
      category: "NIPUN (\u0AA8\u0ABF\u0AAA\u0AC1\u0AA3)",
      diagnosticSummary: `${name} \u0A8F \u0AAA\u0ACB\u0AA4\u0ABE\u0AA8\u0ABE \u0AA7\u0ACB\u0AB0\u0AA3\u0AA8\u0AC0 \u0AA4\u0AAE\u0ABE\u0AAE \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0A9C\u0ACD\u0A9E\u0ABE\u0AA8, \u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE, \u0AAC\u0ABE\u0AA6\u0AAC\u0ABE\u0A95\u0AC0, \u0A97\u0AC1\u0AA3\u0ABE\u0A95\u0ABE\u0AB0 \u0A85\u0AA8\u0AC7 \u0AAD\u0ABE\u0A97\u0ABE\u0A95\u0ABE\u0AB0\u0AA8\u0AC0 \u0A95\u0ACD\u0AB7\u0AAE\u0AA4\u0ABE\u0A93\u0AAE\u0ABE\u0A82 \u0AB6\u0ACD\u0AB0\u0AC7\u0AB7\u0ACD\u0AA0\u0AA4\u0ABE \u0AB9\u0ABE\u0A82\u0AB8\u0AB2 \u0A95\u0AB0\u0AC0 \u0A9B\u0AC7.`,
      actionPlan: [
        "\u0AB5\u0AB0\u0ACD\u0A97\u0AAE\u0ABE\u0A82 \u0A97\u0AA3\u0ABF\u0AA4 \u0AAE\u0ACB\u0AA8\u0ABF\u0A9F\u0AB0 \u0AAC\u0AA8\u0ABE\u0AB5\u0AC0 \u0A85\u0AA8\u0ACD\u0AAF \u0AB8\u0AB9\u0AAA\u0ABE\u0AA0\u0AC0\u0A93\u0AA8\u0AC7 \u0AAE\u0AA6\u0AA6 \u0A95\u0AB0\u0AB5\u0ABE \u0AAA\u0ACD\u0AB0\u0ACB\u0AA4\u0ACD\u0AB8\u0ABE\u0AB9\u0ABF\u0AA4 \u0A95\u0AB0\u0ACB.",
        "\u0A9C\u0A9F\u0ABF\u0AB2 \u0AB5\u0ACD\u0AAF\u0AB5\u0AB9\u0ABE\u0AB0\u0AC1 \u0A95\u0ACB\u0AAF\u0AA1\u0ABE \u0A85\u0AA8\u0AC7 \u0AAC\u0AB9\u0AC1\u0AAA\u0A97\u0AA5\u0ABF\u0AAF\u0ABE\u0A82\u0AB5\u0ABE\u0AB3\u0ABE \u0AA6\u0ABE\u0A96\u0AB2\u0ABE \u0A86\u0AAA\u0ACB.",
        "\u0A97\u0AC1\u0AA3\u0ABE\u0A95\u0ABE\u0AB0 \u0AAF\u0A82\u0AA4\u0ACD\u0AB0 \u0A85\u0AA8\u0AC7 \u0AAD\u0ABE\u0A97\u0ABE\u0A95\u0ABE\u0AB0 \u0AAA\u0AC1\u0AB2 \u0A9C\u0AC7\u0AB5\u0AC0 \u0AAA\u0AA1\u0A95\u0ABE\u0AB0\u0A9C\u0AA8\u0A95 \u0AB0\u0AAE\u0AA4\u0ACB \u0A95\u0AB0\u0ABE\u0AB5\u0ACB."
      ],
      recommendedActivities: ["\u0A97\u0AC1\u0AA3\u0ABE\u0A95\u0ABE\u0AB0 \u0AAF\u0A82\u0AA4\u0ACD\u0AB0", "\u0AAD\u0ABE\u0A97\u0ABE\u0A95\u0ABE\u0AB0 \u0AAA\u0AC1\u0AB2", "\u0AB8\u0AB0\u0AB5\u0ABE\u0AB3\u0ABE \u0AA4\u0ABF\u0A9C\u0ACB\u0AB0\u0AC0 \u0AA4\u0ABE\u0AB3\u0AC1\u0A82"]
    };
  }
  if (lang === "hi") {
    if (isBalvatika) {
      if (cat === "UDAYMAN") {
        return {
          studentName: name,
          category: "UDAYMAN (\u0909\u0926\u092F\u092E\u093E\u0928)",
          diagnosticSummary: `${name} \u0915\u094B \u0967 \u0938\u0947 \u0968\u0966 \u0915\u0940 \u0917\u093F\u0928\u0924\u0940 \u0914\u0930 \u0920\u094B\u0938 \u0935\u0938\u094D\u0924\u0941\u0913\u0902 (\u092B\u0932, \u092E\u094B\u0924\u0940) \u0938\u0947 \u0938\u0902\u0916\u094D\u092F\u093E \u092A\u0939\u091A\u093E\u0928 \u0926\u0943\u0922\u093C \u0915\u0930\u0928\u0947 \u0915\u0947 \u0932\u093F\u090F \u0935\u093F\u0936\u0947\u0937 \u0938\u0939\u093E\u092F\u0924\u093E \u0915\u0940 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u0939\u0948\u0964`,
          actionPlan: [
            "\u092A\u094D\u0930\u0924\u093F\u0926\u093F\u0928 \u0967\u0966 \u092E\u093F\u0928\u091F \u092B\u0932\u094B\u0902, \u0916\u093F\u0932\u094C\u0928\u094B\u0902 \u092F\u093E \u0915\u0902\u0915\u0921\u093C\u094B\u0902 \u0915\u094B \u0917\u093F\u0928\u0915\u0930 \u0967 \u0938\u0947 \u0968\u0966 \u0924\u0915 \u0938\u0902\u0916\u094D\u092F\u093E \u092A\u0939\u091A\u093E\u0928 \u0915\u0930\u093E\u090F\u0902\u0964",
            "\u092A\u0939\u0932\u0947, \u092C\u0940\u091A \u0915\u0940 \u0914\u0930 \u092C\u093E\u0926 \u0915\u0940 \u0938\u0902\u0916\u094D\u092F\u093E \u0915\u0947 \u0932\u093F\u090F \u0916\u0947\u0932 \u0926\u094D\u0935\u093E\u0930\u093E \u0905\u092D\u094D\u092F\u093E\u0938 \u0915\u0930\u093E\u090F\u0902\u0964",
            "\u0967\u0966 \u0924\u0915 \u0915\u0947 \u0938\u0930\u0932 \u091C\u094B\u0921\u093C \u0914\u0930 \u0918\u091F\u093E\u0935 \u091A\u093F\u0924\u094D\u0930\u094B\u0902 \u0935 \u0909\u0902\u0917\u0932\u093F\u092F\u094B\u0902 \u0915\u0940 \u092E\u0926\u0926 \u0938\u0947 \u0938\u093F\u0916\u093E\u090F\u0902\u0964"
          ],
          recommendedActivities: ["\u0917\u093F\u0928\u0947\u0902 \u0914\u0930 \u092A\u093E\u090F\u0902", "\u0938\u0902\u0916\u094D\u092F\u093E \u0930\u0947\u0932\u0917\u093E\u0921\u093C\u0940", "\u092B\u0932 \u0939\u091F\u093E\u0913"]
        };
      }
      if (cat === "PRAGATISHEEL") {
        return {
          studentName: name,
          category: "PRAGATISHEEL (\u092A\u094D\u0930\u0917\u0924\u093F\u0936\u0940\u0932)",
          diagnosticSummary: `${name} \u0967 \u0938\u0947 \u0968\u0966 \u0915\u0940 \u0938\u0902\u0916\u094D\u092F\u093E\u090F\u0902 \u092A\u0939\u091A\u093E\u0928\u0924\u093E \u0939\u0948, \u0932\u0947\u0915\u093F\u0928 \u0967\u0966 \u0924\u0915 \u0915\u0947 \u0938\u0930\u0932 \u091C\u094B\u0921\u093C \u0914\u0930 \u0918\u091F\u093E\u0935 \u092E\u0947\u0902 \u0905\u0927\u093F\u0915 \u0938\u091F\u0940\u0915\u0924\u093E \u092C\u0922\u093C\u093E\u0928\u0947 \u0915\u0940 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u0939\u0948\u0964`,
          actionPlan: [
            "\u0924\u0930\u093E\u091C\u0942 \u0914\u0930 \u091A\u093F\u0924\u094D\u0930\u094B\u0902 \u0915\u0940 \u0938\u0939\u093E\u092F\u0924\u093E \u0938\u0947 \u092C\u0921\u093C\u0940-\u091B\u094B\u091F\u0940 \u0938\u0902\u0916\u094D\u092F\u093E \u0915\u0940 \u0924\u0941\u0932\u0928\u093E \u0915\u093E \u0905\u092D\u094D\u092F\u093E\u0938 \u0915\u0930\u093E\u090F\u0902\u0964",
            "\u0938\u0902\u0916\u094D\u092F\u093E \u0930\u0947\u0916\u093E \u092A\u0930 \u0906\u0917\u0947 \u0914\u0930 \u092A\u0940\u091B\u0947 \u0915\u0942\u0926\u0915\u0930 \u0967\u0966 \u0924\u0915 \u0915\u0947 \u091C\u094B\u0921\u093C-\u0918\u091F\u093E\u0935 \u0915\u0930\u093E\u090F\u0902\u0964",
            "\u0926\u0948\u0928\u093F\u0915 \u091C\u0940\u0935\u0928 \u0915\u0940 \u0935\u0938\u094D\u0924\u0941\u0913\u0902 \u0915\u094B \u092E\u093F\u0932\u093E\u0915\u0930 \u0914\u0930 \u0939\u091F\u093E\u0915\u0930 \u092A\u094D\u0930\u0924\u094D\u092F\u0915\u094D\u0937 \u0905\u092D\u094D\u092F\u093E\u0938 \u0915\u0930\u093E\u090F\u0902\u0964"
          ],
          recommendedActivities: ["\u092E\u0947\u0902\u0922\u0915 \u091B\u0932\u093E\u0902\u0917", "\u092A\u0940\u091B\u0947 \u091B\u0932\u093E\u0902\u0917", "\u0938\u0902\u0916\u094D\u092F\u093E \u0915\u093E\u0930\u094D\u092F\u0936\u093E\u0932\u093E"]
        };
      }
      return {
        studentName: name,
        category: "NIPUN (\u0928\u093F\u092A\u0941\u0923)",
        diagnosticSummary: `${name} \u0928\u0947 \u092C\u093E\u0932\u0935\u093E\u091F\u093F\u0915\u093E \u0915\u0940 \u0967 \u0938\u0947 \u0968\u0966 \u0917\u093F\u0928\u0924\u0940 \u0924\u0925\u093E \u0967\u0966 \u0924\u0915 \u0915\u0947 \u0938\u0930\u0932 \u091C\u094B\u0921\u093C-\u0918\u091F\u093E\u0935 \u0915\u0947 \u0938\u092D\u0940 \u0932\u0915\u094D\u0937\u094D\u092F \u0909\u0924\u094D\u0915\u0943\u0937\u094D\u091F\u0924\u093E \u0938\u0947 \u092A\u094D\u0930\u093E\u092A\u094D\u0924 \u0915\u093F\u090F \u0939\u0948\u0902\u0964`,
        actionPlan: [
          "\u0915\u0915\u094D\u0937\u093E \u092E\u0947\u0902 \u0905\u0928\u094D\u092F \u092E\u093F\u0924\u094D\u0930\u094B\u0902 \u0915\u094B \u0917\u093F\u0928\u0924\u0940 \u0915\u0947 \u0916\u0947\u0932\u094B\u0902 \u092E\u0947\u0902 \u092E\u0926\u0926 \u0915\u0930\u0928\u0947 \u0915\u0947 \u0932\u093F\u090F \u092A\u094D\u0930\u0947\u0930\u093F\u0924 \u0915\u0930\u0947\u0902\u0964",
          "\u0967 \u0938\u0947 \u0968\u0966 \u0938\u0902\u0916\u094D\u092F\u093E \u0915\u094D\u0930\u092E \u0914\u0930 \u0924\u0941\u0932\u0928\u093E \u0915\u0940 \u092E\u091C\u0947\u0926\u093E\u0930 \u092A\u0939\u0947\u0932\u093F\u092F\u093E\u0902 \u0926\u0947\u0902\u0964",
          "\u0967\u0966 \u0924\u0915 \u0915\u0947 \u092E\u094C\u0916\u093F\u0915 \u091C\u094B\u0921\u093C \u0914\u0930 \u0918\u091F\u093E\u0935 \u0915\u0940 \u0916\u0947\u0932 \u0917\u0924\u093F\u0935\u093F\u0927\u093F\u092F\u093E\u0902 \u0915\u0930\u093E\u090F\u0902\u0964"
        ],
        recommendedActivities: ["\u0917\u093F\u0928\u0947\u0902 \u0914\u0930 \u092A\u093E\u090F\u0902", "\u092E\u0947\u0902\u0922\u0915 \u091B\u0932\u093E\u0902\u0917", "\u091C\u094B\u0921\u093C \u0916\u091C\u093E\u0928\u093E \u0924\u093E\u0932\u093E"]
      };
    }
    if (isClass1) {
      if (cat === "UDAYMAN") {
        return {
          studentName: name,
          category: "UDAYMAN (\u0909\u0926\u092F\u092E\u093E\u0928)",
          diagnosticSummary: `${name} \u0915\u094B \u0967 \u0938\u0947 \u096B\u0966 \u0915\u0940 \u0938\u0902\u0916\u094D\u092F\u093E\u0913\u0902, \u0907\u0915\u093E\u0908-\u0926\u0939\u093E\u0908 \u0915\u0947 \u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928 \u0914\u0930 \u092C\u093F\u0928\u093E \u0939\u093E\u0938\u093F\u0932-\u0909\u0927\u093E\u0930 \u0915\u0947 \u0938\u0930\u0932 \u091C\u094B\u0921\u093C-\u0918\u091F\u093E\u0935 \u092E\u0947\u0902 \u092C\u0941\u0928\u093F\u092F\u093E\u0926\u0940 \u0905\u092D\u094D\u092F\u093E\u0938 \u0915\u0940 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u0939\u0948\u0964`,
          actionPlan: [
            "\u0917\u093F\u0928\u0924\u093E\u0930\u093E \u0914\u0930 \u0967\u0966-\u0967\u0966 \u0915\u0947 \u092C\u0902\u0921\u0932 \u092C\u0928\u093E\u0915\u0930 \u0967 \u0938\u0947 \u096B\u0966 \u0924\u0915 \u0907\u0915\u093E\u0908 \u0914\u0930 \u0926\u0939\u093E\u0908 \u0915\u0940 \u0938\u092E\u091D \u092A\u0915\u094D\u0915\u0940 \u0915\u0930\u093E\u090F\u0902\u0964",
            "\u0938\u0902\u0916\u094D\u092F\u093E \u0930\u0947\u0916\u093E \u092A\u0930 \u0906\u0917\u0947 \u0914\u0930 \u092A\u0940\u091B\u0947 \u0915\u0942\u0926\u0915\u0930 \u092C\u093F\u0928\u093E \u0939\u093E\u0938\u093F\u0932 \u0915\u093E \u091C\u094B\u0921\u093C \u0914\u0930 \u092C\u093F\u0928\u093E \u0909\u0927\u093E\u0930 \u0915\u093E \u0918\u091F\u093E\u0935 \u0938\u093F\u0916\u093E\u090F\u0902\u0964",
            "\u0928\u093F\u092A\u0941\u0923 \u0938\u0939\u092A\u093E\u0920\u0940 \u0915\u0947 \u0938\u093E\u0925 \u092A\u0940\u092F\u0930-\u092C\u0921\u0940 \u092C\u0928\u093E\u0915\u0930 \u0967 \u0938\u0947 \u096B\u0966 \u0938\u0902\u0916\u094D\u092F\u093E \u092A\u0939\u091A\u093E\u0928 \u0915\u0947 \u0916\u0947\u0932 \u0915\u0930\u093E\u090F\u0902\u0964"
          ],
          recommendedActivities: ["\u0917\u093F\u0928\u0947\u0902 \u0914\u0930 \u092A\u093E\u090F\u0902", "\u092E\u0947\u0902\u0922\u0915 \u091B\u0932\u093E\u0902\u0917", "\u092B\u0932 \u0939\u091F\u093E\u0913"]
        };
      }
      if (cat === "PRAGATISHEEL") {
        return {
          studentName: name,
          category: "PRAGATISHEEL (\u092A\u094D\u0930\u0917\u0924\u093F\u0936\u0940\u0932)",
          diagnosticSummary: `${name} \u0967 \u0938\u0947 \u096B\u0966 \u0915\u0940 \u0938\u0902\u0916\u094D\u092F\u093E\u090F\u0902 \u0938\u092E\u091D\u0924\u093E \u0939\u0948, \u0932\u0947\u0915\u093F\u0928 \u0938\u0930\u0932 \u091C\u094B\u0921\u093C (\u092C\u093F\u0928\u093E \u0939\u093E\u0938\u093F\u0932), \u0938\u0930\u0932 \u0918\u091F\u093E\u0935 (\u092C\u093F\u0928\u093E \u0909\u0927\u093E\u0930) \u0914\u0930 \u0935\u093F\u0938\u094D\u0924\u093E\u0930\u093F\u0924 \u0930\u0942\u092A \u092E\u0947\u0902 \u0938\u091F\u0940\u0915\u0924\u093E \u092C\u0922\u093C\u093E\u0928\u0947 \u0915\u0940 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u0939\u0948\u0964`,
          actionPlan: [
            "\u0968-\u0905\u0902\u0915\u0940\u092F \u0938\u0902\u0916\u094D\u092F\u093E\u0913\u0902 \u0915\u094B \u0926\u0939\u093E\u0908 \u0914\u0930 \u0907\u0915\u093E\u0908 \u092E\u0947\u0902 \u0935\u093F\u0938\u094D\u0924\u093E\u0930\u093F\u0924 (\u091C\u0948\u0938\u0947 \u0969\u096A = \u0969\u0966 + \u096A) \u0932\u093F\u0916\u0928\u0947 \u0915\u093E \u0905\u092D\u094D\u092F\u093E\u0938 \u0915\u0930\u093E\u090F\u0902\u0964",
            "\u0907\u0915\u093E\u0908 \u0915\u0947 \u0928\u0940\u091A\u0947 \u0907\u0915\u093E\u0908 \u0914\u0930 \u0926\u0939\u093E\u0908 \u0915\u0947 \u0928\u0940\u091A\u0947 \u0926\u0939\u093E\u0908 \u0930\u0916\u0915\u0930 \u092C\u093F\u0928\u093E \u0939\u093E\u0938\u093F\u0932-\u0909\u0927\u093E\u0930 \u0915\u0947 \u0938\u0935\u093E\u0932 \u0939\u0932 \u0915\u0930\u093E\u090F\u0902\u0964",
            "\u0967 \u0938\u0947 \u096B\u0966 \u0915\u0947 \u092C\u0940\u091A \u0915\u0940 \u0938\u0902\u0916\u094D\u092F\u093E\u0913\u0902 \u0915\u0940 \u0924\u0941\u0932\u0928\u093E \u0914\u0930 \u0915\u094D\u0930\u092E\u092C\u0926\u094D\u0927\u0924\u093E \u0915\u0940 \u0917\u0924\u093F\u0935\u093F\u0927\u093F \u0915\u0930\u093E\u090F\u0902\u0964"
          ],
          recommendedActivities: ["\u0938\u0902\u0916\u094D\u092F\u093E \u0930\u0947\u0932\u0917\u093E\u0921\u093C\u0940", "\u091C\u093E\u0926\u0941\u0908 \u091C\u094B\u0921\u093C", "\u092A\u0940\u091B\u0947 \u091B\u0932\u093E\u0902\u0917"]
        };
      }
      return {
        studentName: name,
        category: "NIPUN (\u0928\u093F\u092A\u0941\u0923)",
        diagnosticSummary: `${name} \u0928\u0947 \u0915\u0915\u094D\u0937\u093E \u0967 \u0915\u0947 \u0938\u0902\u0916\u094D\u092F\u093E \u091C\u094D\u091E\u093E\u0928 (\u0967-\u096B\u0966), \u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928 \u0924\u0925\u093E \u0938\u0930\u0932 \u091C\u094B\u0921\u093C-\u0918\u091F\u093E\u0935 \u092E\u0947\u0902 \u092A\u0942\u0930\u094D\u0923 \u0928\u093F\u092A\u0941\u0923\u0924\u093E \u0939\u093E\u0938\u093F\u0932 \u0915\u0940 \u0939\u0948\u0964`,
        actionPlan: [
          "\u0915\u0915\u094D\u0937\u093E \u092E\u0947\u0902 \u0917\u0923\u093F\u0924 \u092E\u093F\u0924\u094D\u0930 \u092C\u0928\u093E\u0915\u0930 \u0938\u0939\u092A\u093E\u0920\u093F\u092F\u094B\u0902 \u0915\u094B \u0967 \u0938\u0947 \u096B\u0966 \u0915\u0947 \u0905\u092D\u094D\u092F\u093E\u0938 \u092E\u0947\u0902 \u092E\u0926\u0926 \u0915\u0930\u0928\u0947 \u0926\u0947\u0902\u0964",
          "\u096B\u0966 \u0924\u0915 \u0915\u0947 \u0938\u0930\u0932 \u091C\u094B\u0921\u093C \u0914\u0930 \u0918\u091F\u093E\u0935 \u0938\u0947 \u091C\u0941\u0921\u093C\u0947 \u0926\u0948\u0928\u093F\u0915 \u091C\u0940\u0935\u0928 \u0915\u0947 \u092A\u094D\u0930\u0936\u094D\u0928 \u0926\u0947\u0902\u0964",
          "\u091B\u0942\u091F\u0940 \u0938\u0902\u0916\u094D\u092F\u093E \u0922\u0942\u0902\u0922\u0928\u0947 \u0914\u0930 \u0938\u0902\u0916\u094D\u092F\u093E \u0915\u094D\u0930\u092E \u0915\u0947 \u0924\u0947\u091C \u0916\u0947\u0932 \u0915\u0930\u093E\u090F\u0902\u0964"
        ],
        recommendedActivities: ["\u0938\u0902\u0916\u094D\u092F\u093E \u0915\u093E\u0930\u094D\u092F\u0936\u093E\u0932\u093E", "\u091C\u094B\u0921\u093C \u0916\u091C\u093E\u0928\u093E \u0924\u093E\u0932\u093E", "\u092A\u0940\u091B\u0947 \u091B\u0932\u093E\u0902\u0917"]
      };
    }
    if (isClass2) {
      if (cat === "UDAYMAN") {
        return {
          studentName: name,
          category: "UDAYMAN (\u0909\u0926\u092F\u092E\u093E\u0928)",
          diagnosticSummary: `${name} \u0915\u094B \u0967 \u0938\u0947 \u0967\u0966\u0966 \u0915\u0940 \u0938\u0902\u0916\u094D\u092F\u093E\u0913\u0902, \u0907\u0915\u093E\u0908-\u0926\u0939\u093E\u0908 \u0915\u0947 \u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928 \u0914\u0930 \u091C\u094B\u0921\u093C-\u0918\u091F\u093E\u0935 \u0915\u0940 \u092C\u0941\u0928\u093F\u092F\u093E\u0926\u0940 \u0938\u092E\u091D \u0938\u094D\u092A\u0937\u094D\u091F \u0915\u0930\u0928\u0947 \u0915\u0940 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u0939\u0948\u0964`,
          actionPlan: [
            "\u0917\u093F\u0928\u0924\u093E\u0930\u093E \u0914\u0930 \u0967\u0966-\u0967\u0966 \u0915\u0947 \u0938\u092E\u0942\u0939 \u092C\u0928\u093E\u0915\u0930 \u0967 \u0938\u0947 \u0967\u0966\u0966 \u0915\u0940 \u0938\u0902\u0916\u094D\u092F\u093E\u0913\u0902 \u0915\u093E \u0935\u093F\u0938\u094D\u0924\u093E\u0930\u093F\u0924 \u0930\u0942\u092A \u0938\u093F\u0916\u093E\u090F\u0902\u0964",
            "\u0938\u0902\u0916\u094D\u092F\u093E \u0930\u0947\u0916\u093E \u092A\u0930 \u0906\u0917\u0947 \u0914\u0930 \u092A\u0940\u091B\u0947 \u0915\u0942\u0926\u0915\u0930 \u091C\u094B\u0921\u093C \u0924\u0925\u093E \u0918\u091F\u093E\u0935 \u0915\u093E \u0905\u092D\u094D\u092F\u093E\u0938 \u0915\u0930\u093E\u090F\u0902\u0964",
            "\u0907\u0915\u093E\u0908 \u0914\u0930 \u0926\u0939\u093E\u0908 \u0915\u094B \u0905\u0932\u0917 \u0930\u0902\u0917\u094B\u0902 \u0938\u0947 \u0932\u093F\u0916\u0915\u0930 \u0915\u0949\u0932\u092E \u091C\u094B\u0921\u093C-\u0918\u091F\u093E\u0935 \u0915\u0930\u093E\u090F\u0902\u0964"
          ],
          recommendedActivities: ["\u0938\u0902\u0916\u094D\u092F\u093E \u0930\u0947\u0932\u0917\u093E\u0921\u093C\u0940", "\u092E\u0947\u0902\u0922\u0915 \u091B\u0932\u093E\u0902\u0917", "\u092B\u0932 \u0939\u091F\u093E\u0913"]
        };
      }
      if (cat === "PRAGATISHEEL") {
        return {
          studentName: name,
          category: "PRAGATISHEEL (\u092A\u094D\u0930\u0917\u0924\u093F\u0936\u0940\u0932)",
          diagnosticSummary: `${name} \u0967 \u0938\u0947 \u0967\u0966\u0966 \u0915\u0940 \u0938\u0902\u0916\u094D\u092F\u093E\u090F\u0902 \u091C\u093E\u0928\u0924\u093E \u0939\u0948, \u0932\u0947\u0915\u093F\u0928 \u0939\u093E\u0938\u093F\u0932 \u0935\u093E\u0932\u0947 \u091C\u094B\u0921\u093C \u0914\u0930 \u0909\u0927\u093E\u0930 \u0935\u093E\u0932\u0947 \u0918\u091F\u093E\u0935 \u092E\u0947\u0902 \u0938\u091F\u0940\u0915\u0924\u093E \u092C\u0922\u093C\u093E\u0928\u0947 \u0915\u0940 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u0939\u0948\u0964`,
          actionPlan: [
            "\u0907\u0915\u093E\u0908 \u0914\u0930 \u0926\u0939\u093E\u0908 \u0915\u094B \u0905\u0932\u0917 \u0930\u0902\u0917\u094B\u0902 \u0938\u0947 \u0926\u0930\u094D\u0936\u093E\u0915\u0930 \u0967\u0966\u0966 \u0924\u0915 \u0939\u093E\u0938\u093F\u0932 \u0935\u093E\u0932\u0947 \u091C\u094B\u0921\u093C \u0915\u093E \u0905\u092D\u094D\u092F\u093E\u0938 \u0915\u0930\u093E\u090F\u0902\u0964",
            "\u0967 \u0926\u0939\u093E\u0908 = \u0967\u0966 \u0907\u0915\u093E\u0908 \u0938\u092E\u091D\u093E\u0915\u0930 \u0909\u0927\u093E\u0930 \u0935\u093E\u0932\u0947 \u0918\u091F\u093E\u0935 \u0915\u093E \u0915\u094D\u0930\u092E\u092C\u0926\u094D\u0927 \u0905\u092D\u094D\u092F\u093E\u0938 \u0915\u0930\u093E\u090F\u0902\u0964",
            "\u0967\u0966\u0966 \u0924\u0915 \u0915\u0947 \u0926\u0948\u0928\u093F\u0915 \u091C\u0940\u0935\u0928 \u0938\u0947 \u091C\u0941\u0921\u093C\u0947 \u091C\u094B\u0921\u093C \u0914\u0930 \u0918\u091F\u093E\u0935 \u0915\u0947 \u0936\u093E\u092C\u094D\u0926\u093F\u0915 \u092A\u094D\u0930\u0936\u094D\u0928 \u0939\u0932 \u0915\u0930\u093E\u090F\u0902\u0964"
          ],
          recommendedActivities: ["\u091C\u093E\u0926\u0941\u0908 \u091C\u094B\u0921\u093C", "\u0926\u0939\u093E\u0908 \u0924\u094B\u0921\u093C\u0928\u0947 \u0915\u0940 \u0915\u093E\u0930\u094D\u092F\u0936\u093E\u0932\u093E", "\u091C\u094B\u0921\u093C \u0916\u091C\u093E\u0928\u093E \u0924\u093E\u0932\u093E"]
        };
      }
      return {
        studentName: name,
        category: "NIPUN (\u0928\u093F\u092A\u0941\u0923)",
        diagnosticSummary: `${name} \u0928\u0947 \u0915\u0915\u094D\u0937\u093E \u0968 \u0915\u0947 \u0967 \u0938\u0947 \u0967\u0966\u0966 \u0938\u0902\u0916\u094D\u092F\u093E \u091C\u094D\u091E\u093E\u0928 \u0914\u0930 \u0939\u093E\u0938\u093F\u0932-\u0909\u0927\u093E\u0930 \u0935\u093E\u0932\u0947 \u091C\u094B\u0921\u093C-\u0918\u091F\u093E\u0935 \u092E\u0947\u0902 \u0909\u0924\u094D\u0915\u0943\u0937\u094D\u091F \u0926\u0915\u094D\u0937\u0924\u093E \u092A\u094D\u0930\u093E\u092A\u094D\u0924 \u0915\u0940 \u0939\u0948\u0964`,
        actionPlan: [
          "\u0915\u0915\u094D\u0937\u093E \u092E\u0947\u0902 \u0917\u0923\u093F\u0924 \u092E\u093E\u0930\u094D\u0917\u0926\u0930\u094D\u0936\u0915 \u092C\u0928\u093E\u0915\u0930 \u092E\u093F\u0924\u094D\u0930\u094B\u0902 \u0915\u094B \u0939\u093E\u0938\u093F\u0932 \u0935 \u0909\u0927\u093E\u0930 \u0938\u092E\u091D\u093E\u0928\u0947 \u0915\u0947 \u0932\u093F\u090F \u092A\u094D\u0930\u0947\u0930\u093F\u0924 \u0915\u0930\u0947\u0902\u0964",
          "\u0967\u0966\u0966 \u0924\u0915 \u0915\u0947 \u0926\u094B-\u091A\u0930\u0923\u0940\u092F \u091C\u094B\u0921\u093C \u0914\u0930 \u0918\u091F\u093E\u0935 \u0915\u0940 \u0935\u094D\u092F\u093E\u0935\u0939\u093E\u0930\u093F\u0915 \u092A\u0939\u0947\u0932\u093F\u092F\u093E\u0902 \u0926\u0947\u0902\u0964",
          "\u092E\u093E\u0928\u0938\u093F\u0915 \u0917\u0923\u0928\u093E \u0914\u0930 \u091B\u0942\u091F\u0940 \u0938\u0902\u0916\u094D\u092F\u093E \u0916\u094B\u091C\u0928\u0947 \u0915\u0940 \u0917\u0924\u093F\u0935\u093F\u0927\u093F\u092F\u093E\u0902 \u0915\u0930\u093E\u090F\u0902\u0964"
        ],
        recommendedActivities: ["\u0938\u0902\u0916\u094D\u092F\u093E \u0915\u093E\u0930\u094D\u092F\u0936\u093E\u0932\u093E", "\u091C\u094B\u0921\u093C \u0916\u091C\u093E\u0928\u093E \u0924\u093E\u0932\u093E", "\u0926\u0939\u093E\u0908 \u0924\u094B\u0921\u093C\u0928\u0947 \u0915\u0940 \u0915\u093E\u0930\u094D\u092F\u0936\u093E\u0932\u093E"]
      };
    }
    if (cat === "UDAYMAN") {
      return {
        studentName: name,
        category: "UDAYMAN (\u0909\u0926\u092F\u092E\u093E\u0928)",
        diagnosticSummary: `${name} \u0915\u094B \u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928 \u0924\u0925\u093E \u091A\u093E\u0930\u094B\u0902 \u092E\u0942\u0932\u092D\u0942\u0924 \u0938\u0902\u0915\u094D\u0930\u093F\u092F\u093E\u0913\u0902 (\u091C\u094B\u0921\u093C, \u0918\u091F\u093E\u0935, \u0917\u0941\u0923\u093E, \u092D\u093E\u0917) \u0915\u0940 \u092C\u0941\u0928\u093F\u092F\u093E\u0926\u0940 \u0938\u092E\u091D \u0938\u094D\u092A\u0937\u094D\u091F \u0915\u0930\u0928\u0947 \u0915\u0940 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u0939\u0948\u0964`,
        actionPlan: [
          "\u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928 \u091A\u093E\u0930\u094D\u091F \u0938\u0947 \u0938\u0902\u0916\u094D\u092F\u093E \u0935\u093F\u0938\u094D\u0924\u093E\u0930 \u0924\u0925\u093E \u091C\u094B\u0921\u093C-\u0918\u091F\u093E\u0935 \u0915\u093E \u092A\u094D\u0930\u0924\u093F\u0926\u093F\u0928 \u0905\u092D\u094D\u092F\u093E\u0938 \u0915\u0930\u093E\u090F\u0902\u0964",
          "\u0938\u092E\u093E\u0928 \u0938\u092E\u0942\u0939 \u0914\u0930 \u092A\u0902\u0915\u094D\u0924\u093F-\u0938\u094D\u0924\u0902\u092D \u092C\u0928\u093E\u0915\u0930 \u0917\u0941\u0923\u093E \u0915\u0940 \u0905\u0935\u0927\u093E\u0930\u0923\u093E \u0938\u094D\u092A\u0937\u094D\u091F \u0915\u0930\u0947\u0902\u0964",
          "\u0935\u0938\u094D\u0924\u0941\u0913\u0902 \u0915\u0947 \u092C\u0930\u093E\u092C\u0930 \u092C\u0902\u091F\u0935\u093E\u0930\u0947 \u0926\u094D\u0935\u093E\u0930\u093E \u092D\u093E\u0917 \u0915\u0940 \u092A\u094D\u0930\u0924\u094D\u092F\u0915\u094D\u0937 \u0938\u092E\u091D \u0935\u093F\u0915\u0938\u093F\u0924 \u0915\u0930\u0947\u0902\u0964"
        ],
        recommendedActivities: ["\u0938\u0902\u0916\u094D\u092F\u093E \u0915\u093E\u0930\u094D\u092F\u0936\u093E\u0932\u093E", "\u092B\u0942\u0932\u094B\u0902 \u0915\u0940 \u0915\u094D\u092F\u093E\u0930\u0940", "\u091F\u0949\u092B\u0940 \u092C\u0902\u091F\u0935\u093E\u0930\u093E"]
      };
    }
    if (cat === "PRAGATISHEEL") {
      return {
        studentName: name,
        category: "PRAGATISHEEL (\u092A\u094D\u0930\u0917\u0924\u093F\u0936\u0940\u0932)",
        diagnosticSummary: `${name} \u092C\u0941\u0928\u093F\u092F\u093E\u0926\u0940 \u0917\u0923\u0928\u093E\u090F\u0902 \u0938\u092E\u091D\u0924\u093E \u0939\u0948, \u0932\u0947\u0915\u093F\u0928 \u0939\u093E\u0938\u093F\u0932-\u0909\u0927\u093E\u0930 \u0935\u093E\u0932\u0947 \u0938\u0935\u093E\u0932\u094B\u0902 \u0924\u0925\u093E \u0917\u0941\u0923\u093E \u0935 \u092D\u093E\u0917 \u092E\u0947\u0902 \u0938\u091F\u0940\u0915\u0924\u093E \u092C\u0922\u093C\u093E\u0928\u0947 \u0915\u0940 \u0906\u0935\u0936\u094D\u092F\u0915\u0924\u093E \u0939\u0948\u0964`,
        actionPlan: [
          "\u0939\u093E\u0938\u093F\u0932 \u0914\u0930 \u0909\u0927\u093E\u0930 \u0935\u093E\u0932\u0947 \u0938\u0935\u093E\u0932\u094B\u0902 \u092E\u0947\u0902 \u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928 \u0915\u0947 \u0905\u0928\u0941\u0938\u093E\u0930 \u0938\u0939\u0940 \u0938\u094D\u0924\u0902\u092D \u0932\u0947\u0916\u0928 \u0915\u093E \u0905\u092D\u094D\u092F\u093E\u0938 \u0915\u0930\u093E\u090F\u0902\u0964",
          "\u092A\u0939\u093E\u0921\u093C\u0947 \u0914\u0930 \u0938\u092E\u0942\u0939 \u0917\u093F\u0928\u0924\u0940 \u0938\u0947 \u0917\u0941\u0923\u093E \u0924\u0925\u093E \u092A\u0942\u0930\u094D\u0923 \u092D\u093E\u0917 \u092E\u0947\u0902 \u0917\u0924\u093F \u092C\u0922\u093C\u093E\u090F\u0902\u0964",
          "\u0926\u0948\u0928\u093F\u0915 \u091C\u0940\u0935\u0928 \u0938\u0947 \u091C\u0941\u0921\u093C\u0947 \u0935\u094D\u092F\u093E\u0935\u0939\u093E\u0930\u093F\u0915 \u0936\u093E\u092C\u094D\u0926\u093F\u0915 \u092A\u094D\u0930\u0936\u094D\u0928\u094B\u0902 \u0915\u093E \u0905\u092D\u094D\u092F\u093E\u0938 \u0915\u0930\u093E\u090F\u0902\u0964"
        ],
        recommendedActivities: ["\u0915\u092A\u0915\u0947\u0915 \u092B\u0948\u0915\u094D\u091F\u094D\u0930\u0940", "\u092A\u0936\u0941 \u0938\u092B\u093E\u0930\u0940 \u0938\u092E\u0942\u0939", "\u0926\u0939\u093E\u0908 \u0924\u094B\u0921\u093C\u0928\u0947 \u0915\u0940 \u0915\u093E\u0930\u094D\u092F\u0936\u093E\u0932\u093E"]
      };
    }
    return {
      studentName: name,
      category: "NIPUN (\u0928\u093F\u092A\u0941\u0923)",
      diagnosticSummary: `${name} \u0928\u0947 \u0905\u092A\u0928\u0940 \u0915\u0915\u094D\u0937\u093E \u0915\u0940 \u0938\u092D\u0940 \u0926\u0915\u094D\u0937\u0924\u093E\u0913\u0902 (\u0938\u0902\u0916\u094D\u092F\u093E \u091C\u094D\u091E\u093E\u0928, \u091C\u094B\u0921\u093C, \u0918\u091F\u093E\u0935, \u0917\u0941\u0923\u093E \u0914\u0930 \u092D\u093E\u0917) \u092E\u0947\u0902 \u092E\u0939\u093E\u0930\u0924 \u0939\u093E\u0938\u093F\u0932 \u0915\u0940 \u0939\u0948\u0964`,
      actionPlan: [
        "\u0915\u0915\u094D\u0937\u093E \u092E\u0947\u0902 \u0917\u0923\u093F\u0924 \u092E\u093E\u0930\u094D\u0917\u0926\u0930\u094D\u0936\u0915 \u092C\u0928\u093E\u0915\u0930 \u0905\u0928\u094D\u092F \u092E\u093F\u0924\u094D\u0930\u094B\u0902 \u0915\u0940 \u0938\u0939\u093E\u092F\u0924\u093E \u0915\u0947 \u0932\u093F\u090F \u092A\u094D\u0930\u0947\u0930\u093F\u0924 \u0915\u0930\u0947\u0902\u0964",
        "\u092C\u0939\u0941-\u091A\u0930\u0923\u0940\u092F \u0935\u094D\u092F\u093E\u0935\u0939\u093E\u0930\u093F\u0915 \u0938\u092E\u0938\u094D\u092F\u093E\u0913\u0902 \u0914\u0930 \u092A\u0939\u0947\u0932\u093F\u092F\u094B\u0902 \u0915\u094B \u0939\u0932 \u0915\u0930\u0928\u0947 \u0915\u0947 \u0905\u0935\u0938\u0930 \u0926\u0947\u0902\u0964",
        "\u0917\u0941\u0923\u093E \u092E\u0936\u0940\u0928 \u0914\u0930 \u092D\u093E\u0917 \u092A\u0941\u0932 \u091C\u0948\u0938\u0940 \u091A\u0941\u0928\u094C\u0924\u0940\u092A\u0942\u0930\u094D\u0923 \u0917\u0924\u093F\u0935\u093F\u0927\u093F\u092F\u094B\u0902 \u092E\u0947\u0902 \u092D\u093E\u0917 \u0932\u0947\u0928\u0947 \u0915\u0947 \u0932\u093F\u090F \u092A\u094D\u0930\u0947\u0930\u093F\u0924 \u0915\u0930\u0947\u0902\u0964"
      ],
      recommendedActivities: ["\u0917\u0941\u0923\u093E \u092E\u0936\u0940\u0928", "\u092D\u093E\u0917 \u092A\u0941\u0932", "\u091C\u094B\u0921\u093C \u0916\u091C\u093E\u0928\u093E \u0924\u093E\u0932\u093E"]
    };
  }
  if (isBalvatika) {
    if (cat === "UDAYMAN") {
      return {
        studentName: name,
        category: "UDAYMAN",
        diagnosticSummary: `${name} needs hands-on counting practice (1\u201320) with concrete objects to build strong number recognition and simple joining/take-away skills within 10.`,
        actionPlan: [
          "Practice daily 10-minute one-to-one counting (1\u201320) using fruits, beads, or blocks.",
          "Reinforce before, between, and after number sequences using a floor number track.",
          "Demonstrate simple addition and take-away subtraction within 10 using physical counters."
        ],
        recommendedActivities: ["Count & Collect", "Number Train", "Take-Away Jungle"]
      };
    }
    if (cat === "PRAGATISHEEL") {
      return {
        studentName: name,
        category: "PRAGATISHEEL",
        diagnosticSummary: `${name} recognizes numbers 1\u201320 well, and is building confidence in comparing quantities and solving concrete addition and subtraction within 10.`,
        actionPlan: [
          "Use balance scale comparisons to strengthen greater, lesser, and equal concepts (1\u201320).",
          "Practice forward and backward hopping on a 1\u201310 number line for addition and subtraction.",
          "Connect joining and take-away stories to everyday classroom objects and toys."
        ],
        recommendedActivities: ["Frog Jump", "Backward Hop", "Number Workshop"]
      };
    }
    return {
      studentName: name,
      category: "NIPUN",
      diagnosticSummary: `${name} has mastered Balvatika counting (1\u201320), number comparisons, and concrete addition and subtraction within 10.`,
      actionPlan: [
        "Invite the student to lead group counting games and help classmates identify numbers.",
        "Provide fun missing-number sequence puzzles within 1\u201320.",
        "Encourage joyful oral addition and take-away story challenges within 10."
      ],
      recommendedActivities: ["Count & Collect", "Frog Jump", "Addition Treasure Lock"]
    };
  }
  if (isClass1) {
    if (cat === "UDAYMAN") {
      return {
        studentName: name,
        category: "UDAYMAN",
        diagnosticSummary: `${name} requires concrete manipulatives (ten-frames and bead strings) to solidify numbers 1\u201350, Tens & Ones place value, and simple addition/subtraction without carrying or borrowing.`,
        actionPlan: [
          "Spend 10 minutes daily bundling groups of ten and loose ones for numbers 1\u201350.",
          "Use number line hopping to visualize simple addition and subtraction within 50 (no carrying/borrowing).",
          "Pair with a peer buddy for guided number recognition and sequence games."
        ],
        recommendedActivities: ["Count & Collect", "Frog Jump", "Take-Away Jungle"]
      };
    }
    if (cat === "PRAGATISHEEL") {
      return {
        studentName: name,
        category: "PRAGATISHEEL",
        diagnosticSummary: `${name} understands numbers 1\u201350, and needs targeted practice expanding 2-digit numbers and solving column addition and subtraction within 50 (without carrying or borrowing).`,
        actionPlan: [
          "Practice expanding 2-digit numbers up to 50 into Tens and Ones (e.g., 34 = 30 + 4).",
          "Align Tens and Ones columns neatly when solving simple addition and subtraction within 50.",
          "Reinforce before, between, after, and greater/lesser comparisons across 1\u201350."
        ],
        recommendedActivities: ["Number Train", "Magic Merge", "Backward Hop"]
      };
    }
    return {
      studentName: name,
      category: "NIPUN",
      diagnosticSummary: `${name} has mastered all Class 1 FLN competencies: numbers 1\u201350, Tens & Ones place value, and simple addition and subtraction within 50.`,
      actionPlan: [
        "Encourage peer mentoring to explain Tens and Ones expansion to classmates.",
        "Offer everyday story problems involving simple addition and subtraction within 50.",
        "Challenge the student with missing-number and sequence puzzles up to 50."
      ],
      recommendedActivities: ["Number Workshop", "Addition Treasure Lock", "Backward Hop"]
    };
  }
  if (isClass2) {
    if (cat === "UDAYMAN") {
      return {
        studentName: name,
        category: "UDAYMAN",
        diagnosticSummary: `${name} needs visual base-10 models to build fluency with numbers 1\u2013100, Tens & Ones place value, and two-digit addition and subtraction.`,
        actionPlan: [
          "Use base-10 rods and unit cubes daily to represent and expand numbers up to 100.",
          "Practice forward and backward number line jumps for addition and subtraction within 100.",
          "Color-code Tens and Ones columns to prevent place-value alignment errors."
        ],
        recommendedActivities: ["Number Train", "Frog Jump", "Take-Away Jungle"]
      };
    }
    if (cat === "PRAGATISHEEL") {
      return {
        studentName: name,
        category: "PRAGATISHEEL",
        diagnosticSummary: `${name} grasps numbers 1\u2013100 well, but needs focused practice with carrying in addition and borrowing in subtraction within 100.`,
        actionPlan: [
          "Color-code Ones and Tens columns during two-digit addition with carrying (up to 100).",
          "Demonstrate trading 1 Ten for 10 Ones using blocks to master subtraction with borrowing.",
          "Introduce short daily shopping word problems combining addition and subtraction within 100."
        ],
        recommendedActivities: ["Magic Merge", "Regrouping Workshop", "Addition Treasure Lock"]
      };
    }
    return {
      studentName: name,
      category: "NIPUN",
      diagnosticSummary: `${name} has mastered Class 2 competencies: numbers 1\u2013100, place value, and addition/subtraction with carrying and borrowing.`,
      actionPlan: [
        "Encourage peer mentoring to help classmates with carrying and borrowing steps.",
        "Assign two-step addition and subtraction story puzzles within 100.",
        "Build mental math fluency with missing-addend lock puzzles."
      ],
      recommendedActivities: ["Number Workshop", "Addition Treasure Lock", "Regrouping Workshop"]
    };
  }
  if (cat === "UDAYMAN") {
    return {
      studentName: name,
      category: "UDAYMAN",
      diagnosticSummary: `${name} requires structured visual scaffolding for place value and foundational practice across grade-level addition, subtraction, multiplication, and exact division.`,
      actionPlan: [
        "Reinforce place value expanded form and column alignment for multi-digit addition and subtraction.",
        "Use equal groups and array visuals to build conceptual understanding of multiplication.",
        "Practice equal sharing models to connect division directly to multiplication facts."
      ],
      recommendedActivities: ["Number Workshop", "Flower Array Garden", "Candy Sharing Party"]
    };
  }
  if (cat === "PRAGATISHEEL") {
    return {
      studentName: name,
      category: "PRAGATISHEEL",
      diagnosticSummary: `${name} grasps core operations well, but needs targeted practice with regrouping accuracy as well as multiplication and exact division fluency.`,
      actionPlan: [
        "Color-code place values during column carrying and borrowing to eliminate alignment slips.",
        "Reinforce grade-level multiplication facts and step-by-step exact division through 5-minute daily drills.",
        "Practice two-step real-world word problems mixing all four operations within the grade number range."
      ],
      recommendedActivities: ["Cupcake Factory", "Animal Grouping Safari", "Regrouping Workshop"]
    };
  }
  return {
    studentName: name,
    category: "NIPUN",
    diagnosticSummary: `${name} has mastered all grade-level FLN competencies across numeracy, addition, subtraction, multiplication, and exact division.`,
    actionPlan: [
      "Encourage peer mentoring to strengthen leadership and mathematical articulation.",
      "Assign multi-step math riddles, estimation challenges, and mental math puzzles within grade bounds.",
      "Promote the student to advanced problem-solving rounds in Multiplication Machine and Division Bridge."
    ],
    recommendedActivities: ["Multiplication Machine", "Division Bridge", "Addition Treasure Lock"]
  };
}
app.post("/api/gemini/tutor-chat", async (req, res) => {
  const { message, standard, language, conversationHistory } = req.body;
  const lang = language || "en";
  const profile = getSyllabusProfile(standard, standard);
  const directMathReply = solveMathQuery(message || "", lang);
  if (directMathReply) {
    return res.json({ success: true, reply: directMathReply });
  }
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const hasValidKey = apiKey && apiKey !== "MY_GEMINI_API_KEY" && apiKey.length > 10;
  if (hasValidKey) {
    try {
      let langInstruction = "Write in warm, clear, simple, child-friendly English with playful emojis.";
      if (lang === "gu") {
        langInstruction = "CRITICAL MANDATORY RULE: You MUST write the ENTIRE reply ONLY in pure GUJARATI (\u0A97\u0AC1\u0A9C\u0AB0\u0ABE\u0AA4\u0AC0 \u0AB2\u0ABF\u0AAA\u0ABF). Do NOT use any English words. Use Gujarati numerals (\u0AE6,\u0AE7,\u0AE8,\u0AE9,\u0AEA,\u0AEB,\u0AEC,\u0AED,\u0AEE,\u0AEF) for all numbers.";
      } else if (lang === "hi") {
        langInstruction = "CRITICAL MANDATORY RULE: You MUST write the ENTIRE reply ONLY in pure HINDI (\u0926\u0947\u0935\u0928\u093E\u0917\u0930\u0940 \u0932\u093F\u092A\u093F). Do NOT use any English words. Use Hindi numerals (\u0966,\u0967,\u0968,\u0969,\u096A,\u096B,\u096C,\u096D,\u096E,\u096F) for all numbers.";
      }
      const historyPrompt = Array.isArray(conversationHistory) ? conversationHistory.slice(-4).map((h) => `${h.sender === "user" ? "Child" : "Tutor"}: ${h.text}`).join("\n") : "";
      const prompt = `You are "GanitMitra AI Tutor", a loving, encouraging, playful primary school math companion for an Indian child in ${profile.stdId === "balvatika" ? "Balvatika" : `Standard ${profile.stdId}`}.
${langInstruction}

STRICT CLASS SYLLABUS BOUNDARY:
- Allowed topics ONLY: ${profile.allowedTopics.join(", ")}
- Syllabus scope: ${profile.syllabusDescription}
${profile.forbiddenTopics.length > 0 ? `- NOT in this class's syllabus (do NOT introduce or suggest practicing these): ${profile.forbiddenTopics.join(", ")}` : ""}

Recent context:
${historyPrompt}

Child asks: "${message}"

Task:
Respond in 2-3 short, loving, easy-to-understand sentences explaining the math concept step-by-step within the child's syllabus level with zero technical jargon. Use concrete examples like apples, frog hops, or counting blocks. Include cheerful emojis!`;
      const apiCall = ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: prompt
      });
      const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error("TIMEOUT")), 3500));
      const response = await Promise.race([apiCall, timeoutPromise]);
      if (response?.text) {
        return res.json({ success: true, reply: response.text });
      }
    } catch (error) {
      console.log("Gemini tutor-chat call graceful fallback:", error?.message);
    }
  }
  let reply = profile.stdId === "balvatika" ? `Great question! Count slowly step by step using apples, fingers, or the number line! Keep practicing! \u{1F31F}` : `Great question! Step by step: break numbers into Tens and Ones or use the number line! Keep practicing! \u{1F31F}`;
  if (lang === "gu") {
    reply = profile.stdId === "balvatika" ? `\u0A96\u0AC2\u0AAC \u0AB8\u0AB0\u0AB8 \u0AAA\u0ACD\u0AB0\u0AB6\u0ACD\u0AA8! "${message}" \u0AB5\u0ABF\u0AB6\u0AC7: \u0AAB\u0AB3\u0ACB, \u0A86\u0A82\u0A97\u0AB3\u0AC0\u0A93 \u0A85\u0AA5\u0AB5\u0ABE \u0AB8\u0A82\u0A96\u0ACD\u0AAF\u0ABE\u0AB0\u0AC7\u0A96\u0ABE\u0AA8\u0AC0 \u0AAE\u0AA6\u0AA6\u0AA5\u0AC0 \u0AA7\u0AC0\u0AAE\u0AC7 \u0AA7\u0AC0\u0AAE\u0AC7 \u0A97\u0AA3\u0AA4\u0AB0\u0AC0 \u0A95\u0AB0\u0AB5\u0ABE\u0AA5\u0AC0 \u0A97\u0AA3\u0ABF\u0AA4 \u0A96\u0AC2\u0AAC \u0AB8\u0AB0\u0AB3 \u0AAC\u0AA8\u0AC0 \u0A9C\u0ABE\u0AAF \u0A9B\u0AC7! \u{1F31F}` : `\u0A96\u0AC2\u0AAC \u0AB8\u0AB0\u0AB8 \u0AAA\u0ACD\u0AB0\u0AB6\u0ACD\u0AA8! "${message}" \u0AB5\u0ABF\u0AB6\u0AC7: \u0A8F\u0A95\u0AAE \u0A85\u0AA8\u0AC7 \u0AA6\u0AB6\u0A95\u0AA8\u0AC0 \u0AB8\u0ACD\u0AA5\u0ABE\u0AA8\u0A95\u0ABF\u0A82\u0AAE\u0AA4 \u0AAA\u0ACD\u0AB0\u0AAE\u0ABE\u0AA3\u0AC7 \u0AAA\u0A97\u0AA5\u0ABF\u0AAF\u0ABE\u0A82 \u0AAA\u0ABE\u0AA1\u0AC0\u0AA8\u0AC7 \u0A85\u0AA5\u0AB5\u0ABE \u0AAE\u0AA3\u0A95\u0ABE \u0A98\u0ACB\u0AA1\u0AC0\u0AA8\u0AC0 \u0AAE\u0AA6\u0AA6\u0AA5\u0AC0 \u0A97\u0AA3\u0AA4\u0AB0\u0AC0 \u0A95\u0AB0\u0AB5\u0ABE\u0AA5\u0AC0 \u0AA6\u0ABE\u0A96\u0AB2\u0ABE \u0A96\u0AC1\u0AAC \u0AB8\u0AB0\u0AB3 \u0AAC\u0AA8\u0AC0 \u0A9C\u0ABE\u0AAF \u0A9B\u0AC7! \u{1F31F}`;
  } else if (lang === "hi") {
    reply = profile.stdId === "balvatika" ? `\u092C\u0939\u0941\u0924 \u092C\u0922\u093C\u093F\u092F\u093E \u092A\u094D\u0930\u0936\u094D\u0928! "${message}" \u0915\u0947 \u0932\u093F\u090F: \u092B\u0932\u094B\u0902, \u0909\u0902\u0917\u0932\u093F\u092F\u094B\u0902 \u092F\u093E \u0938\u0902\u0916\u094D\u092F\u093E \u0930\u0947\u0916\u093E \u0915\u0940 \u092E\u0926\u0926 \u0938\u0947 \u0927\u0940\u0930\u0947-\u0927\u0940\u0930\u0947 \u0917\u093F\u0928\u0924\u0940 \u0915\u0930\u0928\u0947 \u0938\u0947 \u0917\u0923\u093F\u0924 \u092C\u0939\u0941\u0924 \u0906\u0938\u093E\u0928 \u0939\u094B \u091C\u093E\u0924\u093E \u0939\u0948! \u{1F31F}` : `\u092C\u0939\u0941\u0924 \u092C\u0922\u093C\u093F\u092F\u093E \u092A\u094D\u0930\u0936\u094D\u0928! "${message}" \u0915\u0947 \u0932\u093F\u090F: \u0938\u094D\u0925\u093E\u0928\u0940\u092F \u092E\u093E\u0928 \u0914\u0930 \u0917\u093F\u0928\u0924\u093E\u0930\u0947 \u0915\u0940 \u0938\u0939\u093E\u092F\u0924\u093E \u0938\u0947 \u0938\u0902\u0916\u094D\u092F\u093E \u0915\u094B \u0907\u0915\u093E\u0908 \u0914\u0930 \u0926\u0939\u093E\u0908 \u092E\u0947\u0902 \u092C\u093E\u0902\u091F\u0915\u0930 \u0939\u0932 \u0915\u0930\u0928\u0947 \u0938\u0947 \u0917\u0923\u093F\u0924 \u0906\u0938\u093E\u0928 \u0939\u094B \u091C\u093E\u0924\u093E \u0939\u0948! \u{1F31F}`;
  }
  return res.json({ success: true, reply });
});
app.post("/api/gemini/transcribe-audio", async (req, res) => {
  const { audioBase64, mimeType, language } = req.body || {};
  if (!audioBase64 || typeof audioBase64 !== "string") {
    return res.status(400).json({ success: false, error: "Missing audio data" });
  }
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const hasValidKey = apiKey && apiKey !== "MY_GEMINI_API_KEY" && apiKey.length > 10;
  if (!hasValidKey) {
    return res.status(503).json({
      success: false,
      fallbackToBrowserSpeech: true,
      error: "Audio transcription service is not configured."
    });
  }
  const rawMime = typeof mimeType === "string" ? mimeType.split(";")[0].trim().toLowerCase() : "audio/webm";
  const allowedMimes = /* @__PURE__ */ new Set(["audio/webm", "audio/mp4", "audio/mpeg", "audio/mp3", "audio/ogg", "audio/wav", "audio/x-m4a"]);
  const safeMime = allowedMimes.has(rawMime) ? rawMime : "audio/webm";
  const lang = language || "en";
  const langHint = lang === "gu" ? "The speaker is a primary school student speaking in Gujarati (or Gujarati with math numbers). Transcribe accurately in Gujarati script, returning ONLY the spoken question text with no extra commentary." : lang === "hi" ? "The speaker is a primary school student speaking in Hindi (or Hindi with math numbers). Transcribe accurately in Devanagari Hindi script, returning ONLY the spoken question text with no extra commentary." : "The speaker is a primary school student asking a math question in English. Transcribe accurately, returning ONLY the spoken question text with no extra commentary.";
  try {
    const audioPart = {
      inlineData: {
        mimeType: safeMime,
        data: audioBase64
      }
    };
    const response = await ai.models.generateContent({
      model: "gemini-3.5-transcribe",
      contents: {
        parts: [audioPart, { text: `Transcribe this audio clearly. ${langHint}` }]
      }
    });
    const transcript = (response.text || "").trim();
    if (!transcript) {
      return res.status(422).json({
        success: false,
        error: "Could not detect clear speech in the recording."
      });
    }
    return res.json({ success: true, text: transcript });
  } catch (error) {
    console.error("Gemini audio transcription error:", error?.message || error);
    return res.status(502).json({
      success: false,
      fallbackToBrowserSpeech: true,
      error: error?.message || "Audio transcription failed."
    });
  }
});
app.post("/api/gemini/remedial-plan", async (req, res) => {
  const {
    studentName,
    standardId,
    standard,
    category,
    score,
    learnQuizScore,
    accuracy,
    topicBreakdown,
    evalTopicBreakdown,
    language
  } = req.body;
  const lang = language || "en";
  const name = studentName || "Student";
  const cat = category || "UDAYMAN";
  const profile = getSyllabusProfile(standardId, standard);
  const syllabusTopicBreakdown = {};
  profile.allowedTopics.forEach((topic) => {
    if (topicBreakdown && topicBreakdown[topic] !== void 0) {
      syllabusTopicBreakdown[topic] = topicBreakdown[topic];
    }
  });
  const syllabusEvalBreakdown = {};
  if (evalTopicBreakdown && typeof evalTopicBreakdown === "object") {
    profile.allowedTopics.forEach((topic) => {
      if (evalTopicBreakdown[topic] !== void 0) {
        syllabusEvalBreakdown[topic] = evalTopicBreakdown[topic];
      }
    });
  }
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const hasValidKey = apiKey && apiKey !== "MY_GEMINI_API_KEY" && apiKey.length > 10;
  if (hasValidKey) {
    try {
      const prompt = `You are an expert NIPUN Bharat primary school mathematics coach creating a remedial action plan.
Student: ${name}
Class: ${standard} (Standard ID: ${profile.stdId})
Category: ${cat} (Overall Progress Score: ${score}%, Learn Quiz: ${learnQuizScore ?? "N/A"}%, Evaluation Accuracy: ${accuracy}%)

CRITICAL SYLLABUS BOUNDARY (MUST OBEY 100%):
- Allowed Syllabus Topics ONLY: ${profile.allowedTopics.join(", ")}
- Exact Syllabus Scope: ${profile.syllabusDescription}
${profile.forbiddenTopics.length > 0 ? `- STRICTLY FORBIDDEN (NOT IN THIS CLASS'S SYLLABUS \u2014 NEVER mention, assess, or recommend): ${profile.forbiddenTopics.join(", ")}` : ""}

Syllabus-Filtered Game Topic Performance: ${JSON.stringify(syllabusTopicBreakdown)}
Syllabus-Filtered Evaluation Topic Performance: ${JSON.stringify(syllabusEvalBreakdown)}

Language: ${lang} (If 'gu' write strictly in pure Gujarati; if 'hi' in pure Hindi; if 'en' in English).

Return JSON only with this schema:
{
  "studentName": "${name}",
  "category": "${cat}",
  "diagnosticSummary": "2-sentence diagnosis strictly within this class's syllabus topics",
  "actionPlan": ["3 specific pedagogical intervention steps strictly using ONLY allowed syllabus topics"],
  "recommendedActivities": ["3 fun learning games or manipulative activities strictly matching this class's syllabus"]
}`;
      const apiCall = ai.models.generateContent({
        model: "gemini-3.8-flash",
        contents: prompt,
        config: { responseMimeType: "application/json" }
      });
      const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error("TIMEOUT")), 3500));
      const response = await Promise.race([apiCall, timeoutPromise]);
      if (response?.text) {
        const parsed = JSON.parse(response.text);
        const combinedText = [
          parsed.diagnosticSummary || "",
          ...Array.isArray(parsed.actionPlan) ? parsed.actionPlan : [],
          ...Array.isArray(parsed.recommendedActivities) ? parsed.recommendedActivities : []
        ].join(" ");
        const violatesSyllabus = profile.forbiddenPatterns.some((rx) => rx.test(combinedText));
        if (!violatesSyllabus) {
          return res.json({ success: true, plan: parsed });
        }
        console.log(`Gemini remedial-plan violated syllabus boundary for std ${profile.stdId}; using syllabus-safe plan.`);
      }
    } catch (err) {
      console.log("Gemini remedial-plan graceful fallback:", err?.message);
    }
  }
  const plan = buildSyllabusFallbackPlan(name, profile, cat, lang);
  return res.json({ success: true, plan });
});
async function startServer() {
  if (process.env.NODE_ENV === "production") {
    app.use(express.static(path.join(__dirname, "dist")));
    app.get("*", (req, res) => {
      res.sendFile(path.join(__dirname, "dist", "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  app.listen(PORT, "0.0.0.0", () => {
    console.log(`GanitMitra Server running on http://0.0.0.0:${PORT}`);
  });
}
startServer();
