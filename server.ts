import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import fs from 'fs';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.use(express.json({ limit: '15mb' }));

// Initialize Gemini Client safely so server startup never fails if key is missing
const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY || 'FALLBACK_KEY',
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

// Seed data storage
interface StoredStudent {
  id: string;
  name: string;
  rollNo: string;
  standard: string;
  language: string;
  avatar: string;
  xp: number;
  badges: string[];
  learnCompleted: boolean;
  learnQuizScores?: any;
  learnQuizScore?: number;
  gameScores: any;
  evaluationCompleted: boolean;
  evaluationResult?: any;
  weakTaskResult?: any;
  updatedAt: string;
}

const DATA_FILE = path.join(__dirname, 'students_data.json');

const INITIAL_STUDENTS: StoredStudent[] = [];

function loadStudents(): StoredStudent[] {
  try {
    if (fs.existsSync(DATA_FILE)) {
      const data = fs.readFileSync(DATA_FILE, 'utf-8');
      return JSON.parse(data);
    }
  } catch (err) {
    console.error('Failed reading students_data.json', err);
  }
  return [...INITIAL_STUDENTS];
}

function saveStudents(students: StoredStudent[]) {
  try {
    fs.writeFileSync(DATA_FILE, JSON.stringify(students, null, 2), 'utf-8');
  } catch (err) {
    console.error('Failed writing students_data.json', err);
  }
}

let studentsCache = loadStudents();

// 1. Get all students
app.get('/api/students', (req, res) => {
  res.json(studentsCache);
});

// Helper to merge progress without losing any stars or completion
function mergeScores(baseScores: any, newScores: any) {
  const merged: any = { ...baseScores };
  const worlds = ['numeracy', 'addition', 'subtraction', 'multiplication', 'division'];
  worlds.forEach((w) => {
    const b = baseScores?.[w] || { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 };
    const n = newScores?.[w] || { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 };
    merged[w] = {
      stars: Math.max(b.stars || 0, n.stars || 0),
      bestScore: Math.max(b.bestScore || 0, n.bestScore || 0),
      gamesPlayed: Math.max(b.gamesPlayed || 0, n.gamesPlayed || 0),
      accuracy: Math.max(b.accuracy || 0, n.accuracy || 0),
    };
  });
  return merged;
}

// 2. Student Login / Register with strict 3-parameter (name, rollNo, standard) matching
app.post('/api/students/login', (req, res) => {
  const { name, rollNo, standard, language, avatar, existingData } = req.body;
  if (!name || !rollNo || !standard) {
    return res.status(400).json({ error: 'Name, Roll No, and Standard are required' });
  }

  const cleanName = String(name).trim();
  const cleanRoll = String(rollNo).trim();
  const stdStr = String(standard);

  // Strictly check all three parameters: name, rollNo, and standard
  let existingIndex = studentsCache.findIndex(
    (s) =>
      s.name.trim().toLowerCase() === cleanName.toLowerCase() &&
      s.rollNo.trim().toLowerCase() === cleanRoll.toLowerCase() &&
      String(s.standard) === stdStr
  );

  if (existingIndex !== -1) {
    const existing = studentsCache[existingIndex];
    if (language) existing.language = language;
    if (avatar) existing.avatar = avatar;

    // Merge existing local progress only if existingData matches the exact same 3 parameters
    if (
      existingData &&
      existingData.name &&
      existingData.name.trim().toLowerCase() === cleanName.toLowerCase() &&
      existingData.rollNo &&
      existingData.rollNo.trim().toLowerCase() === cleanRoll.toLowerCase() &&
      String(existingData.standard) === stdStr
    ) {
      existing.learnCompleted = existing.learnCompleted || Boolean(existingData.learnCompleted);
      existing.evaluationCompleted = existing.evaluationCompleted || Boolean(existingData.evaluationCompleted);
      if (!existing.evaluationResult && existingData.evaluationResult) {
        existing.evaluationResult = existingData.evaluationResult;
      }
      if (!existing.weakTaskResult && existingData.weakTaskResult) {
        existing.weakTaskResult = existingData.weakTaskResult;
      }
      existing.xp = Math.max(existing.xp || 50, existingData.xp || 50);
      existing.badges = Array.from(new Set([...(existing.badges || []), ...(existingData.badges || [])]));
      existing.gameScores = mergeScores(existing.gameScores, existingData.gameScores);
      if (existingData.learnQuizScores) {
        existing.learnQuizScores = { ...(existing.learnQuizScores || {}), ...existingData.learnQuizScores };
        const qEntries = Object.values(existing.learnQuizScores);
        const totCor = qEntries.reduce((acc: number, q: any) => acc + (q.correct || 0), 0);
        const totQ = qEntries.reduce((acc: number, q: any) => acc + (q.total || 0), 0);
        existing.learnQuizScore = totQ > 0 ? Math.round((totCor / totQ) * 100) : (existingData.learnQuizScore ?? existing.learnQuizScore);
      }
    }
    existing.updatedAt = new Date().toISOString();
    saveStudents(studentsCache);
    return res.json(existing);
  }

  // Ensure roll numbers are unique within the same standard across different student names
  const duplicateRollIndex = studentsCache.findIndex(
    (s) =>
      String(s.standard) === stdStr &&
      s.rollNo.trim().toLowerCase() === cleanRoll.toLowerCase() &&
      s.name.trim().toLowerCase() !== cleanName.toLowerCase()
  );

  if (duplicateRollIndex !== -1) {
    const existingWithRoll = studentsCache[duplicateRollIndex];
    return res.status(400).json({
      error: `Roll number ${cleanRoll} in standard ${stdStr} is already assigned to student "${existingWithRoll.name}". Roll numbers must be unique within a standard.`
    });
  }

  // Create new student for this new combination of (name, rollNo, standard)
  const newStudent: StoredStudent = {
    id: `std-${Date.now()}-${Math.random().toString(36).substring(2, 7)}`,
    name: cleanName,
    rollNo: cleanRoll,
    standard: stdStr,
    language: language || 'en',
    avatar: avatar || '🦁',
    xp: 50,
    badges: ['Welcome Explorer 🌟'],
    learnCompleted: false,
    gameScores: {
      numeracy: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
      addition: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
      subtraction: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
      multiplication: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
      division: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
    },
    evaluationCompleted: false,
    updatedAt: new Date().toISOString(),
  };

  studentsCache.push(newStudent);
  saveStudents(studentsCache);
  res.json(newStudent);
});

// 3. Update student progress with score preservation
app.put('/api/students/:id', (req, res) => {
  const { id } = req.params;
  const updates = req.body;

  let index = studentsCache.findIndex((s) => s.id === id);
  if (index === -1) {
    if (updates.name && updates.rollNo && updates.standard) {
      index = studentsCache.findIndex(
        (s) =>
          s.name.trim().toLowerCase() === String(updates.name).trim().toLowerCase() &&
          s.rollNo.trim().toLowerCase() === String(updates.rollNo).trim().toLowerCase() &&
          String(s.standard) === String(updates.standard)
      );
    }
  }

  if (index === -1) {
    const newStudent: StoredStudent = {
      id,
      name: updates.name || 'Student',
      rollNo: updates.rollNo || '1',
      standard: updates.standard || '1',
      language: updates.language || 'en',
      avatar: updates.avatar || '🦁',
      xp: updates.xp || 50,
      badges: updates.badges || ['Welcome Explorer 🌟'],
      learnCompleted: Boolean(updates.learnCompleted),
      gameScores: updates.gameScores || {
        numeracy: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
        addition: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
        subtraction: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
        multiplication: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
        division: { stars: 0, bestScore: 0, gamesPlayed: 0, accuracy: 0 },
      },
      evaluationCompleted: Boolean(updates.evaluationCompleted),
      evaluationResult: updates.evaluationResult,
      weakTaskResult: updates.weakTaskResult,
      updatedAt: new Date().toISOString(),
    };
    studentsCache.push(newStudent);
    saveStudents(studentsCache);
    return res.json(newStudent);
  }

  const currentStudent = studentsCache[index];
  const mergedScores = updates.gameScores ? mergeScores(currentStudent.gameScores, updates.gameScores) : currentStudent.gameScores;
  const mergedBadges = updates.badges ? Array.from(new Set([...(currentStudent.badges || []), ...updates.badges])) : currentStudent.badges;

  // Merge learn quiz scores per level and compute overall quiz percentage
  let mergedQuizScores = currentStudent.learnQuizScores || {};
  if (updates.learnQuizScores) {
    mergedQuizScores = { ...mergedQuizScores, ...updates.learnQuizScores };
  }
  const qEntries = Object.values(mergedQuizScores);
  const totCor = qEntries.reduce((acc: number, q: any) => acc + (q.correct || 0), 0);
  const totQ = qEntries.reduce((acc: number, q: any) => acc + (q.total || 0), 0);
  const mergedQuizScore = totQ > 0 ? Math.round((totCor / totQ) * 100) : (updates.learnQuizScore ?? currentStudent.learnQuizScore);

  studentsCache[index] = {
    ...currentStudent,
    ...updates,
    gameScores: mergedScores,
    xp: updates.xp ? Math.max(currentStudent.xp || 50, updates.xp) : currentStudent.xp,
    badges: mergedBadges,
    learnCompleted: updates.learnCompleted !== undefined ? Boolean(updates.learnCompleted) : currentStudent.learnCompleted,
    learnQuizScores: mergedQuizScores,
    learnQuizScore: mergedQuizScore,
    evaluationCompleted: updates.evaluationCompleted !== undefined ? Boolean(updates.evaluationCompleted) : currentStudent.evaluationCompleted,
    evaluationResult: updates.evaluationResult !== undefined ? updates.evaluationResult : currentStudent.evaluationResult,
    weakTaskResult: updates.weakTaskResult !== undefined ? updates.weakTaskResult : currentStudent.weakTaskResult,
    updatedAt: new Date().toISOString(),
  };

  saveStudents(studentsCache);
  res.json(studentsCache[index]);
});

// 3.5 Delete student record
app.delete('/api/students/:id', (req, res) => {
  const { id } = req.params;
  const name = req.query.name ? String(req.query.name).trim().toLowerCase() : '';
  const rollNo = req.query.rollNo ? String(req.query.rollNo).trim().toLowerCase() : '';
  const standard = req.query.standard ? String(req.query.standard).trim() : '';

  const initialCount = studentsCache.length;

  studentsCache = studentsCache.filter((s) => {
    // 1. Direct ID match
    if (s.id === id) return false;

    // 2. Composite id match standard-rollNo
    const parts = id.split('-');
    if (parts.length >= 2) {
      const std = parts[0];
      const roll = parts.slice(1).join('-');
      if (String(s.standard) === std && s.rollNo.trim().toLowerCase() === roll.trim().toLowerCase()) {
        return false;
      }
    }

    // 3. Query params matching name, rollNo, standard if provided
    if (name && rollNo && standard) {
      if (
        s.name.trim().toLowerCase() === name &&
        s.rollNo.trim().toLowerCase() === rollNo &&
        String(s.standard) === standard
      ) {
        return false;
      }
    }

    return true;
  });

  saveStudents(studentsCache);
  res.json({
    success: true,
    message: 'Student deleted successfully',
    removedCount: initialCount - studentsCache.length,
  });
});

// 4. AI Math Problem Generator (Personalized to student performance)
app.post('/api/gemini/generate-problem', async (req, res) => {
  const { standard, topic, weakAreas, language } = req.body;
  if (!process.env.GEMINI_API_KEY || process.env.GEMINI_API_KEY === 'MY_GEMINI_API_KEY') {
    return res.json({
      success: true,
      problem: {
        question: language === 'gu' ? 'વિશેષ મહાવરો પ્રશ્ન' : language === 'hi' ? 'विशेष अभ्यास प्रश्न' : 'Targeted Practice Problem',
        options: ['1', '2', '3', '4'],
        correctAnswer: 0,
        explanation: 'Great practice!',
      },
      fallback: true,
    });
  }
  try {
    const prompt = `You are a warm, joyful primary school math tutor for Indian students under NIPUN Bharat.
Standard: ${standard} (Balvatika: 1-10; Std 1: 1-50 no carrying/borrowing; Std 2: 1-100; Std 3: 1-1000; Std 4: 1-10000; Std 5: 1-100000).
Topic: ${topic}
Student weak areas: ${weakAreas ? JSON.stringify(weakAreas) : 'Needs visual practice'}
Language: ${language || 'en'} (if 'gu' write Gujarati, if 'hi' write Hindi, if 'en' write English).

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
      model: 'gemini-3.8-flash',
      contents: prompt,
      config: {
        responseMimeType: 'application/json',
      },
    });

    const parsed = JSON.parse(response.text || '{}');
    return res.json({ success: true, problem: parsed });
  } catch (error: any) {
    console.log('Gemini generate-problem handled fallback:', error?.message);
    return res.json({
      success: true,
      problem: {
        question: language === 'gu' ? 'વિશેષ મહાવરો પ્રશ્ન' : language === 'hi' ? 'विशेष अभ्यास प्रश्न' : 'Targeted Practice Problem',
        options: ['1', '2', '3', '4'],
        correctAnswer: 0,
        explanation: 'Great practice!',
      },
      fallback: true,
    });
  }
});

// Helper for smart pedagogical math explanation
function generatePedagogicalExplanation(question: string, userAnswer: string, correctAnswer: string, lang: string): string {
  if (lang === 'gu') {
    if (question.includes('+')) {
      return `ખૂબ સરસ પ્રયાસ! 🌟 સરવાળો કરવા માટે પહેલી સંખ્યાથી આગળ બીજી સંખ્યા જેટલા ડગલાં સંખ્યારેખા પર કૂદો, તેથી સાચો જવાબ ${correctAnswer} મળે છે!`;
    }
    if (question.includes('-')) {
      return `સરસ ગણતરી! 💡 બાદબાકી એટલે વસ્તુઓ ઓછી કરવી અથવા સંખ્યારેખા પર પાછળ ડગલાં કૂદવું. તેથી સાચો જવાબ ${correctAnswer} છે!`;
    }
    if (question.includes('×') || question.includes('જૂથ')) {
      return `અદ્ભુત! 🌸 ગુણાકાર એટલે એક જ જૂથની વસ્તુઓને વારંવાર એકસાથે ગણવી. તેથી સાચો જવાબ ${correctAnswer} થાય છે!`;
    }
    if (question.includes('÷') || question.includes('વહેંચ')) {
      return `શાબાશ! 🏘️ ભાગાકાર એટલે બધી વસ્તુઓને સરખે ભાગે વહેંચવી. તેથી દરેકને ${correctAnswer} મળે!`;
    }
    if (question.includes('સ્થાનકિંમત') || question.includes('સ્થાન')) {
      return `ખૂબ સુંદર! 🧮 સ્થાનકિંમત અંક કયા સ્થાનમાં (એકમ, દશક, સો કે હજાર) છે તેના પર આધાર રાખે છે. તેથી સાચો જવાબ ${correctAnswer} છે!`;
    }
    return `ખૂબ સારો પ્રયાસ! 🎈 વસ્તુઓ ધીમે ધીમે ગણીને કે સંખ્યારેખાની મદદથી ગણતરી કરતાં સાચો જવાબ ${correctAnswer} મળે છે!`;
  }
  if (lang === 'hi') {
    if (question.includes('+')) {
      return `बहुत सुंदर प्रयास! 🌟 जोड़ करने के लिए पहली संख्या से आगे दूसरी संख्या जितने कदम संख्या रेखा पर कूदें, इसलिए सही उत्तर ${correctAnswer} है!`;
    }
    if (question.includes('-')) {
      return `अच्छा प्रयास! 💡 घटाव का अर्थ है कुल वस्तुओं में से कम करना या संख्या रेखा पर पीछे कदम चलना। इसलिए सही उत्तर ${correctAnswer} है!`;
    }
    if (question.includes('×') || question.includes('समूह')) {
      return `अद्भुत! 🌸 गुणा का अर्थ है समान समूहों को बार-बार एक साथ जोड़ना। इसलिए सही उत्तर ${correctAnswer} बनता है!`;
    }
    if (question.includes('÷') || question.includes('बांट')) {
      return `शाबाश! 🏘️ भाग का अर्थ है वस्तुओं को सभी मित्रों में बराबर-बराबर बांटना। इसलिए प्रत्येक को ${correctAnswer} मिलेंगे!`;
    }
    if (question.includes('स्थानीय मान')) {
      return `बहुत सुंदर! 🧮 स्थानीय मान इस बात पर निर्भर करता है कि अंक किस स्थान (इकाई, दहाई, सैकड़ा, हजार) पर है। इसलिए सही उत्तर ${correctAnswer} है!`;
    }
    return `शानदार प्रयास! 🎈 वस्तुओं को धीरे-धीरे गिनकर अथवा संख्या रेखा की सहायता से देखने पर सही उत्तर ${correctAnswer} मिलता है!`;
  }
  // English
  if (question.includes('+')) {
    return `Super effort! 🌟 To add, start at the first number and jump forward on the number line to reach the correct answer ${correctAnswer}!`;
  }
  if (question.includes('-')) {
    return `Great try! 💡 Subtraction means taking away objects or hopping backwards. That is why the correct answer is ${correctAnswer}!`;
  }
  if (question.includes('×') || question.includes('groups')) {
    return `Brilliant work! 🌸 Multiplication is simply counting equal groups together. So the correct answer is ${correctAnswer}!`;
  }
  if (question.includes('÷') || question.includes('shared')) {
    return `Well done! 🏘️ Division means sharing things equally among friends. So each one gets ${correctAnswer}!`;
  }
  return `Great try! 🎈 By counting objects step by step or hopping along the number line, we find the correct answer is ${correctAnswer}!`;
}

// 5. AI Explainer & Tutor (Friendly encouraging explanations in strict target language)
app.post('/api/gemini/explain', async (req, res) => {
  const { question, userAnswer, correctAnswer, standard, language } = req.body;
  const lang = language || 'en';
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const hasValidKey = apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.length > 10;

  if (!hasValidKey) {
    const explanation = generatePedagogicalExplanation(question || '', userAnswer || '', correctAnswer || '', lang);
    return res.json({ success: true, explanation });
  }

  try {
    let langInstruction = 'Write in clear, warm, child-friendly English.';
    if (lang === 'gu') {
      langInstruction =
        'CRITICAL RULE: You MUST write the ENTIRE explanation ONLY in pure GUJARATI (ગુજરાતી લિપિ). Do NOT write any English words. Use Gujarati numerals (૦,૧,૨,૩,૪,૫,૬,૭,૮,૯) if mentioning numbers.';
    } else if (lang === 'hi') {
      langInstruction =
        'CRITICAL RULE: You MUST write the ENTIRE explanation ONLY in pure HINDI (देवनागरी लिपि). Do NOT write any English words. Use Hindi numerals (०,१,२,३,४,५,६,७,८,९) if mentioning numbers.';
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

    const apiCall = ai.models
      .generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
      })
      .catch((err) => {
        console.log('Gemini explain API call graceful catch:', err?.message || err);
        return null;
      });

    const timeoutPromise = new Promise((resolve) => setTimeout(() => resolve(null), 3500));
    const response: any = await Promise.race([apiCall, timeoutPromise]);

    if (response?.text) {
      return res.json({ success: true, explanation: response.text });
    }
    const explanation = generatePedagogicalExplanation(question || '', userAnswer || '', correctAnswer || '', lang);
    return res.json({ success: true, explanation });
  } catch (error: any) {
    console.log('Gemini explain graceful catch:', error?.message);
    const explanation = generatePedagogicalExplanation(question || '', userAnswer || '', correctAnswer || '', lang);
    return res.json({ success: true, explanation });
  }
});

// Helper for parsing digits and direct math query solving
function parseDigitsToAscii(str: string): string {
  const guDigits: Record<string, string> = { '૦': '0', '૧': '1', '૨': '2', '૩': '3', '૪': '4', '૫': '5', '૬': '6', '૭': '7', '૮': '8', '૯': '9' };
  const hiDigits: Record<string, string> = { '०': '0', '१': '1', '२': '2', '३': '3', '४': '4', '५': '5', '६': '6', '७': '7', '८': '8', '९': '9' };
  return str.replace(/[૦-૯]/g, (m) => guDigits[m] || m).replace(/[०-९]/g, (m) => hiDigits[m] || m);
}

function formatDigitsLocal(num: number | string, lang: string): string {
  const s = String(num);
  if (lang === 'gu') {
    const gu = ['૦', '૧', '૨', '૩', '૪', '૫', '૬', '૭', '૮', '૯'];
    return s.replace(/\d/g, (d) => gu[parseInt(d, 10)]);
  }
  if (lang === 'hi') {
    const hi = ['०', '१', '२', '३', '४', '५', '६', '७', '८', '९'];
    return s.replace(/\d/g, (d) => hi[parseInt(d, 10)]);
  }
  return s;
}

function solveMathQuery(msg: string, lang: string): string | null {
  const rawLower = msg.toLowerCase();
  const cleanMsg = parseDigitsToAscii(msg);

  // 1. Multiplication with Carries (e.g. "176 x 5", "176 * 5", "૧૭૬ × ૫ નો ગુણાકાર વદ્દી સાથે")
  const multMatch = cleanMsg.match(/(\d+)\s*[*xX×]\s*(\d+)/);
  if (multMatch) {
    const a = parseInt(multMatch[1], 10);
    const b = parseInt(multMatch[2], 10);
    const prod = a * b;

    // Detailed carry calculation for multi-digit multiplication
    const aStr = String(a);
    const onesDigit = parseInt(aStr[aStr.length - 1], 10);
    const onesProd = onesDigit * b;
    const onesWrite = onesProd % 10;
    const onesCarry = Math.floor(onesProd / 10);

    if (lang === 'gu') {
      let carryText = `• એકમ ગણતરી: ${formatDigitsLocal(onesDigit, lang)} × ${formatDigitsLocal(b, lang)} = ${formatDigitsLocal(onesProd, lang)}. એકમમાં ${formatDigitsLocal(onesWrite, lang)} લખો`;
      if (onesCarry > 0) {
        carryText += ` અને દશકના સ્થાન પર ${formatDigitsLocal(onesCarry, lang)} વદ્દી ચડાવો!`;
      }
      return `🌟 ${formatDigitsLocal(a, lang)} × ${formatDigitsLocal(b, lang)} નો પગથિયાંવાર ગુણાકાર:\n` +
        carryText + '\n' +
        `• આગળના અંકોનો ગુણાકાર કરી તેમાં વદ્દી ઉમેરો.\n` +
        `✅ અંતિમ સાચો ગુણાકાર = ${formatDigitsLocal(prod, lang)} 🎯`;
    }
    if (lang === 'hi') {
      let carryText = `• इकाई गणना: ${formatDigitsLocal(onesDigit, lang)} × ${formatDigitsLocal(b, lang)} = ${formatDigitsLocal(onesProd, lang)}. इकाई में ${formatDigitsLocal(onesWrite, lang)} लिखें`;
      if (onesCarry > 0) {
        carryText += ` और दहाई पर ${formatDigitsLocal(onesCarry, lang)} हासिल जोड़ें!`;
      }
      return `🌟 ${formatDigitsLocal(a, lang)} × ${formatDigitsLocal(b, lang)} का चरणबद्ध गुणा:\n` +
        carryText + '\n' +
        `• आगे के अंकों का गुणा करके हासिल जोड़ते जाएं।\n` +
        `✅ अंतिम सही उत्तर = ${formatDigitsLocal(prod, lang)} 🎯`;
    }
    return `🌟 Step-by-Step Multiplication for ${a} × ${b}:\n` +
      `• Ones Place: ${onesDigit} × ${b} = ${onesProd}. Write ${onesWrite}` +
      (onesCarry > 0 ? ` and carry ${onesCarry} to Tens!\n` : '\n') +
      `• Multiply remaining digits and add the carries.\n` +
      `✅ Final Answer = ${prod} 🎯`;
  }

  // 2. Subtraction with Borrowing (e.g. "52 - 27", "૧૦૦ - ૩૫")
  const subMatch = cleanMsg.match(/(\d+)\s*[-−]\s*(\d+)/);
  if (subMatch) {
    const a = parseInt(subMatch[1], 10);
    const b = parseInt(subMatch[2], 10);
    const diff = a - b;

    const aOnes = a % 10;
    const bOnes = b % 10;
    const needsBorrow = aOnes < bOnes;

    if (lang === 'gu') {
      let borrowExplanation = needsBorrow
        ? `• એકમનો અંક (${formatDigitsLocal(aOnes, lang)}) નાનો હોવાથી દશકમાંથી ૧ દશકો લો (જેથી એકમ ${formatDigitsLocal(aOnes + 10, lang)} બનશે)!\n• બાદબાકી: ${formatDigitsLocal(aOnes + 10, lang)} - ${formatDigitsLocal(bOnes, lang)} = ${formatDigitsLocal((aOnes + 10) - bOnes, lang)}.\n`
        : `• એકમમાંથી એકમ બાદ કરો: ${formatDigitsLocal(aOnes, lang)} - ${formatDigitsLocal(bOnes, lang)} = ${formatDigitsLocal(aOnes - bOnes, lang)}.\n`;
      return `🌴 ${formatDigitsLocal(a, lang)} - ${formatDigitsLocal(b, lang)} ની પગથિયાંવાર બાદબાકી:\n` +
        borrowExplanation +
        `• દશકના સ્થાનની બાદબાકી પૂરી કરો.\n` +
        `✅ સાચો જવાબ = ${formatDigitsLocal(diff, lang)} 💡`;
    }
    if (lang === 'hi') {
      let borrowExplanation = needsBorrow
        ? `• इकाई का अंक (${formatDigitsLocal(aOnes, lang)}) छोटा होने से दहाई से १ उधार लें (इकाई ${formatDigitsLocal(aOnes + 10, lang)} बन जाएगी)!\n• घटाव: ${formatDigitsLocal(aOnes + 10, lang)} - ${formatDigitsLocal(bOnes, lang)} = ${formatDigitsLocal((aOnes + 10) - bOnes, lang)}.\n`
        : `• इकाई में से इकाई घटाएं: ${formatDigitsLocal(aOnes, lang)} - ${formatDigitsLocal(bOnes, lang)} = ${formatDigitsLocal(aOnes - bOnes, lang)}.\n`;
      return `🌴 ${formatDigitsLocal(a, lang)} - ${formatDigitsLocal(b, lang)} का चरणबद्ध घटाव:\n` +
        borrowExplanation +
        `• दहाई के स्थान का घटाव पूरा करें।\n` +
        `✅ सही उत्तर = ${formatDigitsLocal(diff, lang)} 💡`;
    }
    return `🌴 Step-by-Step Subtraction for ${a} - ${b}:\n` +
      (needsBorrow
        ? `• Since ${aOnes} < ${bOnes}, borrow 1 Ten into 10 Ones (making ${aOnes + 10})!\n• Subtract Ones: ${aOnes + 10} - ${bOnes} = ${(aOnes + 10) - bOnes}.\n`
        : `• Subtract Ones: ${aOnes} - ${bOnes} = ${aOnes - bOnes}.\n`) +
      `• Subtract Tens place.\n` +
      `✅ Final Result = ${diff} 💡`;
  }

  // 3. Division (e.g. "273 / 3", "81 ÷ 9")
  const divMatch = cleanMsg.match(/(\d+)\s*[/÷]\s*(\d+)/);
  if (divMatch) {
    const a = parseInt(divMatch[1], 10);
    const b = parseInt(divMatch[2], 10);
    if (b > 0) {
      const q = Math.floor(a / b);
      const r = a % b;

      if (lang === 'gu') {
        return `🏘️ ${formatDigitsLocal(a, lang)} ÷ ${formatDigitsLocal(b, lang)} નો સરળ ભાગાકાર:\n` +
          `• ભાજક ${formatDigitsLocal(b, lang)} વડે સૌથી ડાબી બાજુના અંકથી ભાગ ચલાવો.\n` +
          `• દરેક વખતે બાદબાકી કરી આગલો અંક નીચે ઉતારો.\n` +
          `✅ ભાગફળ = ${formatDigitsLocal(q, lang)} ${r > 0 ? `| શેષ = ${formatDigitsLocal(r, lang)}` : '| (નિઃશેષ)'} 🌟`;
      }
      if (lang === 'hi') {
        return `🏘️ ${formatDigitsLocal(a, lang)} ÷ ${formatDigitsLocal(b, lang)} का आसान भाग:\n` +
          `• भाजक ${formatDigitsLocal(b, lang)} से बाईं ओर से भाग देना प्रारंभ करें।\n` +
          `• घटाव करके अगला अंक नीचे लाएं।\n` +
          `✅ भागफल = ${formatDigitsLocal(q, lang)} ${r > 0 ? `| शेषफल = ${formatDigitsLocal(r, lang)}` : '| (पूर्ण विभाजित)'} 🌟`;
      }
      return `🏘️ Step-by-Step Division for ${a} ÷ ${b}:\n` +
        `• Divide left-most digits by divisor ${b}.\n` +
        `• Multiply, subtract, and bring down the next digit.\n` +
        `✅ Quotient = ${q} ${r > 0 ? `| Remainder = ${r}` : '| (No remainder)'} 🌟`;
    }
  }

  // 4. Addition with Carries (e.g. "48 + 35")
  const addMatch = cleanMsg.match(/(\d+)\s*\+\s*(\d+)/);
  if (addMatch) {
    const a = parseInt(addMatch[1], 10);
    const b = parseInt(addMatch[2], 10);
    const sum = a + b;
    const onesSum = (a % 10) + (b % 10);

    if (lang === 'gu') {
      return `🍎 ${formatDigitsLocal(a, lang)} + ${formatDigitsLocal(b, lang)} નો સરવાળો:\n` +
        `• એકમ + એકમ: ${formatDigitsLocal(a % 10, lang)} + ${formatDigitsLocal(b % 10, lang)} = ${formatDigitsLocal(onesSum, lang)}` +
        (onesSum > 9 ? ` (એકમમાં ${formatDigitsLocal(onesSum % 10, lang)} લખો, દશક પર ૧ વદ્દી મૂકો)!\n` : '.\n') +
        `• દશક + દશક + વદ્દી ઉમેરો.\n` +
        `✅ સાચો સરવાળો = ${formatDigitsLocal(sum, lang)} 🌟`;
    }
    if (lang === 'hi') {
      return `🍎 ${formatDigitsLocal(a, lang)} + ${formatDigitsLocal(b, lang)} का जोड़:\n` +
        `• इकाई + इकाई: ${formatDigitsLocal(a % 10, lang)} + ${formatDigitsLocal(b % 10, lang)} = ${formatDigitsLocal(onesSum, lang)}` +
        (onesSum > 9 ? ` (इकाई में ${formatDigitsLocal(onesSum % 10, lang)} लिखें, दहाई पर १ हासिल लगाएं)!\n` : '.\n') +
        `• दहाई + दहाई + हासिल जोड़ें।\n` +
        `✅ सही योग = ${formatDigitsLocal(sum, lang)} 🌟`;
    }
    return `🍎 Addition for ${a} + ${b}:\n` +
      `• Add Ones: ${a % 10} + ${b % 10} = ${onesSum}` +
      (onesSum > 9 ? ` (write ${onesSum % 10}, carry 1 to Tens)!\n` : '.\n') +
      `• Add Tens place + carry.\n` +
      `✅ Total Sum = ${sum} 🌟`;
  }

  // 5. Concept: Place Value (સ્થાનકિંમત / स्थानीय मान / Place Value / Expanded Form)
  if (
    cleanMsg.includes('સ્થાનકિંમત') ||
    cleanMsg.includes('સ્થાન') ||
    cleanMsg.includes('સ્થાનિક') ||
    cleanMsg.includes('स्थानीय मान') ||
    rawLower.includes('place value') ||
    rawLower.includes('expanded form')
  ) {
    if (lang === 'gu') {
      return `🧮 સ્થાનકિંમત (Place Value) એટલે શું?\n` +
        `કોઈપણ સંખ્યામાં અંક કયા સ્થાન પર બેઠો છે તેના આધારે તેની કિંમત નક્કી થાય છે:\n` +
        `• એકમ (Ones): ૧ થી ૯ (છૂટા સિક્કા/મણકા)\n` +
        `• દશક (Tens): ૧ દશક = ૧૦ એકમ (૧૦ નું જૂથ)\n` +
        `• સો (Hundreds): ૧ સો = ૧૦૦ (૧૦ દશકનું જૂથ)\n` +
        `• હજાર (Thousands): ૧ હજાર = ૧૦૦૦\n` +
        `💡 ઉદાહરણ: ૨૪૫ = ૨ સો (૨૦૦) + ૪ દશક (૪૦) + ૫ એકમ (૫)!`;
    }
    if (lang === 'hi') {
      return `🧮 स्थानीय मान (Place Value) क्या है?\n` +
        `संख्या में अंक जिस स्थान पर रहता है, वही उसका स्थानीय मान तय करता है:\n` +
        `• इकाई (Ones): १ से ९ तक (खुले सिक्के/मोती)\n` +
        `• दहाई (Tens): १ दहाई = १० इकाई (१० का समूह)\n` +
        `• सैकड़ा (Hundreds): १ सैकड़ा = १००\n` +
        `• हजार (Thousands): १ हजार = १०००\n` +
        `💡 उदाहरण: २४५ = २ सैकड़ा (२००) + ४ दहाई (४०) + ५ इकाई (५)!`;
    }
    return `🧮 What is Place Value?\n` +
      `The value of a digit based on where it sits in a number:\n` +
      `• Ones: 1 to 9 (single counters or ₹1 coins)\n` +
      `• Tens: 1 Ten = 10 Ones (bundle of 10)\n` +
      `• Hundreds: 1 Hundred = 100 (10 tens)\n` +
      `• Thousands: 1 Thousand = 1000\n` +
      `💡 Example: 245 = 2 Hundreds (200) + 4 Tens (40) + 5 Ones (5)!`;
  }

  // 6. Concept: Subtraction with Borrowing (દશકો / उधार / Borrowing)
  if (
    cleanMsg.includes('દશકો') ||
    cleanMsg.includes('બાદબાકી') ||
    cleanMsg.includes('ઉધાર') ||
    cleanMsg.includes('उधार') ||
    rawLower.includes('borrow') ||
    rawLower.includes('borrowing') ||
    rawLower.includes('regroup')
  ) {
    if (lang === 'gu') {
      return `💡 દશકો લઈને બાદબાકી કરવાની જાદુઈ રીત:\n` +
        `• જ્યારે એકમનો ઉપરનો અંક નીચેના અંક કરતાં નાનો હોય (દા.ત. ૨ માંથી ૭ બાદ ન થાય):\n` +
        `૧. ડાબી બાજુના દશક પાસેથી ૧ દશક ઉછીનો લો.\n` +
        `૨. દશકમાંથી ૧ ઓછો થાય છે, અને એકમમાં ૧૦ ઉમેરાય છે (જેથી ૨ બની જાય ૧૨)!\n` +
        `૩. હવે ૧૨ માંથી ૭ સરળતાથી બાદ કરો = ૫! 🌟`;
    }
    if (lang === 'hi') {
      return `💡 उधार लेकर घटाव करने का सरल नियम:\n` +
        `• जब इकाई का ऊपर का अंक नीचे के अंक से छोटा हो (जैसे २ में से ७ नहीं घट सकता):\n` +
        `१. बाईं ओर दहाई से १ दहाई उधार लें।\n` +
        `२. दहाई में से १ कम हो जाएगा, और इकाई में १० जुड़ जाएंगे (२ बन जाएगा १२)!\n` +
        `३. अब १२ में से ७ आसानी से घटाएं = ५! 🌟`;
    }
    return `💡 How to Do Subtraction with Borrowing:\n` +
      `• When the top Ones digit is smaller than bottom digit (e.g., 2 - 7):\n` +
      `1. Borrow 1 Ten from the Tens column next door.\n` +
      `2. Tens drops by 1, and Ones gets +10 (so 2 becomes 12)!\n` +
      `3. Now simply subtract: 12 - 7 = 5! 🌟`;
  }

  // 7. Concept: Easy Division (ભાગાકાર / भाग / Divide / Sharing)
  if (
    cleanMsg.includes('ભાગાકાર') ||
    cleanMsg.includes('વહેંચ') ||
    cleanMsg.includes('ભાગ') ||
    rawLower.includes('divide') ||
    rawLower.includes('division')
  ) {
    if (lang === 'gu') {
      return `🏘️ ભાગાકાર એટલે સરખે ભાગે વહેંચણી (Equal Sharing)!\n` +
        `• ઉદાહરણ: ૧૫ ચોકલેટ ૩ મિત્રોમાં સરખી વહેંચવી હોય તો:\n` +
        `• ૩ નો ઘડિયો બોલો જ્યાં સુધી ૧૫ ન આવે: ૩ × ૫ = ૧૫!\n` +
        `• તેથી દરેક મિત્રને ૫ ચોકલેટ મળશે (ભાગફળ = ૫, શેષ = ૦)! 🎯`;
    }
    if (lang === 'hi') {
      return `🏘️ भाग यानी सभी मित्रों में बराबर-बराबर बांटना (Equal Sharing)!\n` +
        `• उदाहरण: १५ चॉकलेट ३ मित्रों में बराबर बांटनी हों:\n` +
        `• ३ का पहाड़ा पढ़ें जब तक १५ न आए: ३ × ५ = १५!\n` +
        `• अतः प्रत्येक मित्र को ५ चॉकलेट मिलेंगी (भागफल = ५, शेषफल = ०)! 🎯`;
    }
    return `🏘️ Division means Equal Sharing!\n` +
      `• Example: To share 15 cookies equally among 3 friends:\n` +
      `• Count by 3s until you reach 15: 3 × 5 = 15!\n` +
      `• So each friend gets 5 cookies (Quotient = 5, Remainder = 0)! 🎯`;
  }

  // 8. Concept: Multiplication Tables (ઘડિયા / पहाड़े / Tables)
  const tableMatch = cleanMsg.match(/(?:table of|ઘડિયો|પહાડો|પહાડા|पहाड़ा)\s*(\d+)/i) || cleanMsg.match(/(\d+)\s*(?:નો ઘડિયો|કા પહાડા|का पहाड़ा)/i);
  if (tableMatch) {
    const num = parseInt(tableMatch[1], 10);
    if (num > 0 && num <= 25) {
      let tableLines: string[] = [];
      for (let i = 1; i <= 10; i++) {
        tableLines.push(`${formatDigitsLocal(num, lang)} × ${formatDigitsLocal(i, lang)} = ${formatDigitsLocal(num * i, lang)}`);
      }
      return `🌸 ${formatDigitsLocal(num, lang)} નો ઘડિયો:\n` + tableLines.join('\n');
    }
  }

  return null;
}

// Helper: Exact NIPUN Bharat syllabus profile for every class (Balvatika to Standard 5)
interface SyllabusProfile {
  stdId: 'balvatika' | '1' | '2' | '3' | '4' | '5';
  allowedTopics: ('numeracy' | 'addition' | 'subtraction' | 'multiplication' | 'division')[];
  forbiddenTopics: string[];
  forbiddenPatterns: RegExp[];
  syllabusDescription: string;
}

function resolveStandardId(standardId?: string, standardLabel?: string): 'balvatika' | '1' | '2' | '3' | '4' | '5' {
  const raw = String(standardId || standardLabel || '').trim().toLowerCase();
  if (raw === 'balvatika' || raw.includes('balvatika') || raw.includes('બાલવાટિકા') || raw.includes('बालवाटिका')) {
    return 'balvatika';
  }
  if (raw === '1' || /\b1\b/.test(raw) || raw.includes('૧') || raw.includes('१')) return '1';
  if (raw === '2' || /\b2\b/.test(raw) || raw.includes('૨') || raw.includes('२')) return '2';
  if (raw === '3' || /\b3\b/.test(raw) || raw.includes('૩') || raw.includes('३')) return '3';
  if (raw === '4' || /\b4\b/.test(raw) || raw.includes('૪') || raw.includes('४')) return '4';
  if (raw === '5' || /\b5\b/.test(raw) || raw.includes('૫') || raw.includes('५')) return '5';
  return '3';
}

function getSyllabusProfile(standardId?: string, standardLabel?: string): SyllabusProfile {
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
    /division bridge/i,
  ];
  const carryBorrowPatterns = [
    /\bcarry(ing)?\b/i,
    /\bborrow(ing)?\b/i,
    /\bregroup(ing)?\b/i,
    /વદ્દી/i,
    /દશકા/i,
    /દશકો/i,
    /हासिल/i,
    /उधार/i,
  ];

  switch (stdId) {
    case 'balvatika':
      return {
        stdId,
        allowedTopics: ['numeracy', 'addition', 'subtraction'],
        forbiddenTopics: ['multiplication', 'division', 'times tables', 'carrying/regrouping', 'borrowing', 'numbers above 20'],
        forbiddenPatterns: [...mulDivPatterns, ...carryBorrowPatterns],
        syllabusDescription:
          'Balvatika: Counting & number recognition 1–20, before/between/after order, greater/lesser comparison, concrete addition within 10 (no carrying), and concrete take-away subtraction within 10 (no borrowing).',
      };
    case '1':
      return {
        stdId,
        allowedTopics: ['numeracy', 'addition', 'subtraction'],
        forbiddenTopics: ['multiplication', 'division', 'times tables', 'carrying/regrouping', 'borrowing', 'numbers above 50'],
        forbiddenPatterns: [...mulDivPatterns, ...carryBorrowPatterns],
        syllabusDescription:
          'Class 1: Numbers 1–50, tens and ones place value & expansion, before/between/after, comparison, column addition within 50 WITHOUT carrying, and column subtraction within 50 WITHOUT borrowing.',
      };
    case '2':
      return {
        stdId,
        allowedTopics: ['numeracy', 'addition', 'subtraction'],
        forbiddenTopics: ['multiplication', 'division', 'times tables', 'numbers above 100'],
        forbiddenPatterns: [...mulDivPatterns],
        syllabusDescription:
          'Class 2: Numbers 1–100, tens and ones place value & expanded form, sequence order & comparison, addition within 100 (with and without carrying), and subtraction within 100 (with and without borrowing).',
      };
    case '3':
      return {
        stdId,
        allowedTopics: ['numeracy', 'addition', 'subtraction', 'multiplication', 'division'],
        forbiddenTopics: ['fractions', 'decimals', 'remainders in division', 'numbers above 1,000'],
        forbiddenPatterns: [],
        syllabusDescription:
          'Class 3: Numbers up to 1,000 (Ones, Tens, Hundreds), 3-digit addition with carrying, 3-digit subtraction with borrowing, 1-digit × 1-digit & 2-digit × 1-digit multiplication (answers within 1,000), and exact whole-number division.',
      };
    case '4':
      return {
        stdId,
        allowedTopics: ['numeracy', 'addition', 'subtraction', 'multiplication', 'division'],
        forbiddenTopics: ['fractions', 'decimals', 'numbers above 10,000'],
        forbiddenPatterns: [],
        syllabusDescription:
          'Class 4: Numbers up to 10,000 (Thousands place), 4-digit addition and subtraction, multiplication up to 3-digit × 1-digit (within 10,000), and exact whole-number division up to 3-digit ÷ 1-digit.',
      };
    case '5':
    default:
      return {
        stdId: '5',
        allowedTopics: ['numeracy', 'addition', 'subtraction', 'multiplication', 'division'],
        forbiddenTopics: [],
        forbiddenPatterns: [],
        syllabusDescription:
          'Class 5: Indian place-value system up to 1,00,000 (Lakhs), large addition and subtraction within 1,00,000, multiplication up to 2-digit × 2-digit, and exact whole-number division up to 2-digit ÷ 2-digit.',
      };
  }
}

function buildSyllabusFallbackPlan(
  name: string,
  profile: SyllabusProfile,
  cat: string,
  lang: string
) {
  const std = profile.stdId;
  const isBalvatika = std === 'balvatika';
  const isClass1 = std === '1';
  const isClass2 = std === '2';

  if (lang === 'gu') {
    if (isBalvatika) {
      if (cat === 'UDAYMAN') {
        return {
          studentName: name,
          category: 'UDAYMAN (ઉદયમાન)',
          diagnosticSummary: `${name} ને ૧ થી ૨૦ ની ગણતરી અને મૂર્ત વસ્તુઓ (ફળ, મણકા) દ્વારા સંખ્યા ઓળખ દ્રઢ કરવા વિશેષ માર્ગદર્શનની જરૂર છે.`,
          actionPlan: [
            'દૈનિક ૧૦ મિનિટ ફળ, રમકડાં કે કાંકરા ગણીને ૧ થી ૨૦ ની સંખ્યા ઓળખ કરાવો.',
            'પહેલાંની, વચ્ચેની અને પછીની સંખ્યા માટે રમત દ્વારા મહાવરો કરાવો.',
            '૧૦ સુધીના સરવાળા અને બાદબાકી ચિત્રો તથા આંગળીઓ વડે શીખવો.',
          ],
          recommendedActivities: ['ગણો અને મેળવો', 'સંખ્યા ગાડી', 'ફળો ખાઈ જાઓ'],
        };
      }
      if (cat === 'PRAGATISHEEL') {
        return {
          studentName: name,
          category: 'PRAGATISHEEL (પ્રગતિશીલ)',
          diagnosticSummary: `${name} ૧ થી ૨૦ ની સંખ્યાઓ ઓળખે છે, પરંતુ ૧૦ સુધીના સાદા સરવાળા અને બાદબાકીમાં વધુ ચોકસાઈ લાવવાની જરૂર છે.`,
          actionPlan: [
            'ત્રાજવા અને ચિત્રોની મદદથી નાની-મોટી સંખ્યાની તુલનાનો મહાવરો કરાવો.',
            'સંખ્યારેખા પર આગળ અને પાછળ કૂદીને ૧૦ સુધીના સરવાળા-બાદબાકી કરાવો.',
            'રોજિંદા જીવનની વસ્તુઓ ઉમેરીને અને ઓછી કરીને પ્રત્યક્ષ મહાવરો આપો.',
          ],
          recommendedActivities: ['દેડકા કૂદકો', 'પાછળ કૂદકો', 'સંખ્યા કાર્યશાળા'],
        };
      }
      return {
        studentName: name,
        category: 'NIPUN (નિપુણ)',
        diagnosticSummary: `${name} એ બાલવાટિકાના તમામ સંખ્યાજ્ઞાન (૧-૨૦) અને ૧૦ સુધીના સરવાળા-બાદબાકીના લક્ષ્યો શ્રેષ્ઠ રીતે સિદ્ધ કર્યા છે.`,
        actionPlan: [
          'વર્ગના અન્ય મિત્રોને ગણતરીની રમતોમાં મદદ કરવા પ્રોત્સાહિત કરો.',
          '૧ થી ૨૦ ની સંખ્યા ક્રમ અને તુલનાના મજેદાર કોયડા આપો.',
          '૧૦ સુધીના મૌખિક સરવાળા અને બાદબાકીની રમતો રમાડો.',
        ],
        recommendedActivities: ['ગણો અને મેળવો', 'દેડકા કૂદકો', 'સરવાળા તિજોરી તાળું'],
      };
    }

    if (isClass1) {
      if (cat === 'UDAYMAN') {
        return {
          studentName: name,
          category: 'UDAYMAN (ઉદયમાન)',
          diagnosticSummary: `${name} ને ૧ થી ૫૦ ની સંખ્યાઓ, એકમ-દશકની સ્થાનકિંમત અને વદ્દી-દશકા વગરના સરવાળા-બાદબાકીમાં પાયાના સહારાની જરૂર છે.`,
          actionPlan: [
            'મણકા ઘોડી અને ૧૦-૧૦ ના જૂથ બનાવીને ૧ થી ૫૦ સુધી એકમ અને દશકની સમજ પાકી કરાવો.',
            'સંખ્યારેખા પર આગળ અને પાછળ કૂદીને સાદા સરવાળા તથા સાદી બાદબાકી કરાવો.',
            'નિપુણ સહપાઠી સાથે મિત્ર જોડી બનાવી ૧ થી ૫૦ ની સંખ્યા ઓળખની રમતો રમાડો.',
          ],
          recommendedActivities: ['ગણો અને મેળવો', 'દેડકા કૂદકો', 'ફળો ખાઈ જાઓ'],
        };
      }
      if (cat === 'PRAGATISHEEL') {
        return {
          studentName: name,
          category: 'PRAGATISHEEL (પ્રગતિશીલ)',
          diagnosticSummary: `${name} ૧ થી ૫૦ ની સંખ્યાઓ જાણે છે, પરંતુ વદ્દી વગરના સરવાળા, દશકા વગરની બાદબાકી અને સંખ્યા વિસ્તરણમાં ચોકસાઈ વધારવાની જરૂર છે.`,
          actionPlan: [
            '૨-અંકની સંખ્યાઓને દશક અને એકમમાં વિસ્તૃત (જેમ કે ૩૪ = ૩૦ + ૪) લખવાનો દૈનિક મહાવરો કરાવો.',
            'એકમ નીચે એકમ અને દશક નીચે દશક ગોઠવીને વદ્દી વગરના સરવાળા અને દશકા વગરની બાદબાકી શીખવો.',
            '૧ થી ૫૦ ની વચ્ચેની સંખ્યાઓની તુલના અને ક્રમ ગોઠવણીની પ્રવૃત્તિ કરાવો.',
          ],
          recommendedActivities: ['સંખ્યા ગાડી', 'જાદુઈ જોડાણ', 'પાછળ કૂદકો'],
        };
      }
      return {
        studentName: name,
        category: 'NIPUN (નિપુણ)',
        diagnosticSummary: `${name} એ ધોરણ ૧ ના સંખ્યાજ્ઞાન (૧-૫૦), સ્થાનકિંમત અને સાદા સરવાળા-બાદબાકીમાં શ્રેષ્ઠ નિપુણતા મેળવી છે.`,
        actionPlan: [
          'વર્ગમાં ગણિત મિત્ર બનાવી અન્ય વિદ્યાર્થીઓને ૧ થી ૫૦ ના દાખલામાં મદદ કરવા પ્રેરિત કરો.',
          '૫૦ સુધીના સરવાળા અને બાદબાકીના રોજિંદા વ્યવહારિક કોયડા આપો.',
          'ખૂટતી સંખ્યા શોધવાની અને સંખ્યા ક્રમની ઝડપી રમતો કરાવો.',
        ],
        recommendedActivities: ['સંખ્યા કાર્યશાળા', 'સરવાળા તિજોરી તાળું', 'પાછળ કૂદકો'],
      };
    }

    if (isClass2) {
      if (cat === 'UDAYMAN') {
        return {
          studentName: name,
          category: 'UDAYMAN (ઉદયમાન)',
          diagnosticSummary: `${name} ને ૧ થી ૧૦૦ ની સંખ્યાઓ, એકમ-દશકની સ્થાનકિંમત અને સરવાળા-બાદબાકીની સંકલ્પના દ્રઢ કરવા વિશેષ માર્ગદર્શનની જરૂર છે.`,
          actionPlan: [
            'મણકા ઘોડી અને ૧૦-૧૦ ના જૂથ વડે ૧ થી ૧૦૦ ની સંખ્યાઓનું વિસ્તૃત સ્વરૂપ શીખવો.',
            'સંખ્યારેખા પર આગળ અને પાછળ કૂદીને સરવાળા અને બાદબાકીનો પ્રત્યક્ષ મહાવરો કરાવો.',
            'એકમ અને દશકને અલગ રંગથી લખીને પાયાના સરવાળા-બાદબાકી કરાવો.',
          ],
          recommendedActivities: ['સંખ્યા ગાડી', 'દેડકા કૂદકો', 'ફળો ખાઈ જાઓ'],
        };
      }
      if (cat === 'PRAGATISHEEL') {
        return {
          studentName: name,
          category: 'PRAGATISHEEL (પ્રગતિશીલ)',
          diagnosticSummary: `${name} ૧ થી ૧૦૦ ની સંખ્યાઓ સમજે છે, પરંતુ વદ્દીવાળા સરવાળા અને દશકાવાળી બાદબાકીમાં વધુ ચોકસાઈ જરૂરી છે.`,
          actionPlan: [
            'એકમ અને દશકને અલગ રંગથી દર્શાવી વદ્દીવાળા સરવાળા (૧૦૦ સુધી) નો મહાવરો કરાવો.',
            '૧ દશક = ૧૦ એકમની સમજ આપી દશકાવાળી બાદબાકીનો ક્રમશઃ અભ્યાસ કરાવો.',
            '૧૦૦ સુધીના રોજિંદા જીવન આધારિત સરવાળા અને બાદબાકીના શાબ્દિક કોયડા આપો.',
          ],
          recommendedActivities: ['જાદુઈ જોડાણ', 'દશક છૂટા કરવાની રીત', 'સરવાળા તિજોરી તાળું'],
        };
      }
      return {
        studentName: name,
        category: 'NIPUN (નિપુણ)',
        diagnosticSummary: `${name} એ ધોરણ ૨ ના ૧ થી ૧૦૦ ના સંખ્યાજ્ઞાન તથા વદ્દી-દશકાવાળા સરવાળા-બાદબાકીમાં શ્રેષ્ઠ નિપુણતા હાંસલ કરી છે.`,
        actionPlan: [
          'વર્ગમાં ગણિત સહાયક બનાવી સહપાઠીઓને વદ્દી અને દશકા સમજાવવા પ્રોત્સાહિત કરો.',
          '૧૦૦ સુધીના બે પગથિયાંવાળા સરવાળા અને બાદબાકીના કોયડા આપો.',
          'માનસિક ગણતરી અને ખૂટતા અંકો શોધવાની પ્રવૃત્તિ કરાવો.',
        ],
        recommendedActivities: ['સંખ્યા કાર્યશાળા', 'સરવાળા તિજોરી તાળું', 'દશક છૂટા કરવાની રીત'],
      };
    }

    // Classes 3, 4, 5 (Gujarati)
    if (cat === 'UDAYMAN') {
      return {
        studentName: name,
        category: 'UDAYMAN (ઉદયમાન)',
        diagnosticSummary: `${name} ને સ્થાનકિંમત તથા ચારેય મૂળભૂત ક્રિયાઓ (સરવાળા, બાદબાકી, ગુણાકાર, ભાગાકાર) ની પાયાની સમજ દ્રઢ કરવા વિશેષ માર્ગદર્શનની જરૂર છે.`,
        actionPlan: [
          'સ્થાનકિંમત ચાર્ટ દ્વારા સંખ્યાઓનું વિસ્તૃત સ્વરૂપ અને સરવાળા-બાદબાકીનો દૈનિક મહાવરો કરાવો.',
          'સરખા જૂથ અને હાર-સ્તંભ દ્વારા ગુણાકારની સંકલ્પના સ્પષ્ટ કરાવો.',
          'વસ્તુઓની સરખી વહેંચણી દ્વારા ભાગાકારની પ્રત્યક્ષ સમજ આપો.',
        ],
        recommendedActivities: ['સંખ્યા કાર્યશાળા', 'ફૂલોની સમાન હાર', 'ચોકલેટ વહેંચણી'],
      };
    }
    if (cat === 'PRAGATISHEEL') {
      return {
        studentName: name,
        category: 'PRAGATISHEEL (પ્રગતિશીલ)',
        diagnosticSummary: `${name} પાયાની ગણતરી જાણે છે, પરંતુ વદ્દી-દશકાવાળા દાખલા તેમજ ગુણાકાર અને ભાગાકારમાં ચોકસાઈ વધારવાની જરૂર છે.`,
        actionPlan: [
          'વદ્દી અને દશકાવાળા દાખલાઓમાં સ્થાનકિંમત પ્રમાણે ગોઠવણીનો મહાવરો કરાવો.',
          'ઘડિયા અને જૂથ ગણતરી દ્વારા ગુણાકાર અને નિઃશેષ ભાગાકારની ઝડપ વધારો.',
          'રોજબરોજના વ્યવહારિક કોયડાઓ ઉકેલવાની નિયમિત તક આપો.',
        ],
        recommendedActivities: ['કપકેક ફેક્ટરી', 'પ્રાણીઓની સફારી', 'દશક છૂટા કરવાની રીત'],
      };
    }
    return {
      studentName: name,
      category: 'NIPUN (નિપુણ)',
      diagnosticSummary: `${name} એ પોતાના ધોરણની તમામ સંખ્યાજ્ઞાન, સરવાળા, બાદબાકી, ગુણાકાર અને ભાગાકારની ક્ષમતાઓમાં શ્રેષ્ઠતા હાંસલ કરી છે.`,
      actionPlan: [
        'વર્ગમાં ગણિત મોનિટર બનાવી અન્ય સહપાઠીઓને મદદ કરવા પ્રોત્સાહિત કરો.',
        'જટિલ વ્યવહારુ કોયડા અને બહુપગથિયાંવાળા દાખલા આપો.',
        'ગુણાકાર યંત્ર અને ભાગાકાર પુલ જેવી પડકારજનક રમતો કરાવો.',
      ],
      recommendedActivities: ['ગુણાકાર યંત્ર', 'ભાગાકાર પુલ', 'સરવાળા તિજોરી તાળું'],
    };
  }

  if (lang === 'hi') {
    if (isBalvatika) {
      if (cat === 'UDAYMAN') {
        return {
          studentName: name,
          category: 'UDAYMAN (उदयमान)',
          diagnosticSummary: `${name} को १ से २० की गिनती और ठोस वस्तुओं (फल, मोती) से संख्या पहचान दृढ़ करने के लिए विशेष सहायता की आवश्यकता है।`,
          actionPlan: [
            'प्रतिदिन १० मिनट फलों, खिलौनों या कंकड़ों को गिनकर १ से २० तक संख्या पहचान कराएं।',
            'पहले, बीच की और बाद की संख्या के लिए खेल द्वारा अभ्यास कराएं।',
            '१० तक के सरल जोड़ और घटाव चित्रों व उंगलियों की मदद से सिखाएं।',
          ],
          recommendedActivities: ['गिनें और पाएं', 'संख्या रेलगाड़ी', 'फल हटाओ'],
        };
      }
      if (cat === 'PRAGATISHEEL') {
        return {
          studentName: name,
          category: 'PRAGATISHEEL (प्रगतिशील)',
          diagnosticSummary: `${name} १ से २० की संख्याएं पहचानता है, लेकिन १० तक के सरल जोड़ और घटाव में अधिक सटीकता बढ़ाने की आवश्यकता है।`,
          actionPlan: [
            'तराजू और चित्रों की सहायता से बड़ी-छोटी संख्या की तुलना का अभ्यास कराएं।',
            'संख्या रेखा पर आगे और पीछे कूदकर १० तक के जोड़-घटाव कराएं।',
            'दैनिक जीवन की वस्तुओं को मिलाकर और हटाकर प्रत्यक्ष अभ्यास कराएं।',
          ],
          recommendedActivities: ['मेंढक छलांग', 'पीछे छलांग', 'संख्या कार्यशाला'],
        };
      }
      return {
        studentName: name,
        category: 'NIPUN (निपुण)',
        diagnosticSummary: `${name} ने बालवाटिका की १ से २० गिनती तथा १० तक के सरल जोड़-घटाव के सभी लक्ष्य उत्कृष्टता से प्राप्त किए हैं।`,
        actionPlan: [
          'कक्षा में अन्य मित्रों को गिनती के खेलों में मदद करने के लिए प्रेरित करें।',
          '१ से २० संख्या क्रम और तुलना की मजेदार पहेलियां दें।',
          '१० तक के मौखिक जोड़ और घटाव की खेल गतिविधियां कराएं।',
        ],
        recommendedActivities: ['गिनें और पाएं', 'मेंढक छलांग', 'जोड़ खजाना ताला'],
      };
    }

    if (isClass1) {
      if (cat === 'UDAYMAN') {
        return {
          studentName: name,
          category: 'UDAYMAN (उदयमान)',
          diagnosticSummary: `${name} को १ से ५० की संख्याओं, इकाई-दहाई के स्थानीय मान और बिना हासिल-उधार के सरल जोड़-घटाव में बुनियादी अभ्यास की आवश्यकता है।`,
          actionPlan: [
            'गिनतारा और १०-१० के बंडल बनाकर १ से ५० तक इकाई और दहाई की समझ पक्की कराएं।',
            'संख्या रेखा पर आगे और पीछे कूदकर बिना हासिल का जोड़ और बिना उधार का घटाव सिखाएं।',
            'निपुण सहपाठी के साथ पीयर-बडी बनाकर १ से ५० संख्या पहचान के खेल कराएं।',
          ],
          recommendedActivities: ['गिनें और पाएं', 'मेंढक छलांग', 'फल हटाओ'],
        };
      }
      if (cat === 'PRAGATISHEEL') {
        return {
          studentName: name,
          category: 'PRAGATISHEEL (प्रगतिशील)',
          diagnosticSummary: `${name} १ से ५० की संख्याएं समझता है, लेकिन सरल जोड़ (बिना हासिल), सरल घटाव (बिना उधार) और विस्तारित रूप में सटीकता बढ़ाने की आवश्यकता है।`,
          actionPlan: [
            '२-अंकीय संख्याओं को दहाई और इकाई में विस्तारित (जैसे ३४ = ३० + ४) लिखने का अभ्यास कराएं।',
            'इकाई के नीचे इकाई और दहाई के नीचे दहाई रखकर बिना हासिल-उधार के सवाल हल कराएं।',
            '१ से ५० के बीच की संख्याओं की तुलना और क्रमबद्धता की गतिविधि कराएं।',
          ],
          recommendedActivities: ['संख्या रेलगाड़ी', 'जादुई जोड़', 'पीछे छलांग'],
        };
      }
      return {
        studentName: name,
        category: 'NIPUN (निपुण)',
        diagnosticSummary: `${name} ने कक्षा १ के संख्या ज्ञान (१-५०), स्थानीय मान तथा सरल जोड़-घटाव में पूर्ण निपुणता हासिल की है।`,
        actionPlan: [
          'कक्षा में गणित मित्र बनाकर सहपाठियों को १ से ५० के अभ्यास में मदद करने दें।',
          '५० तक के सरल जोड़ और घटाव से जुड़े दैनिक जीवन के प्रश्न दें।',
          'छूटी संख्या ढूंढने और संख्या क्रम के तेज खेल कराएं।',
        ],
        recommendedActivities: ['संख्या कार्यशाला', 'जोड़ खजाना ताला', 'पीछे छलांग'],
      };
    }

    if (isClass2) {
      if (cat === 'UDAYMAN') {
        return {
          studentName: name,
          category: 'UDAYMAN (उदयमान)',
          diagnosticSummary: `${name} को १ से १०० की संख्याओं, इकाई-दहाई के स्थानीय मान और जोड़-घटाव की बुनियादी समझ स्पष्ट करने की आवश्यकता है।`,
          actionPlan: [
            'गिनतारा और १०-१० के समूह बनाकर १ से १०० की संख्याओं का विस्तारित रूप सिखाएं।',
            'संख्या रेखा पर आगे और पीछे कूदकर जोड़ तथा घटाव का अभ्यास कराएं।',
            'इकाई और दहाई को अलग रंगों से लिखकर कॉलम जोड़-घटाव कराएं।',
          ],
          recommendedActivities: ['संख्या रेलगाड़ी', 'मेंढक छलांग', 'फल हटाओ'],
        };
      }
      if (cat === 'PRAGATISHEEL') {
        return {
          studentName: name,
          category: 'PRAGATISHEEL (प्रगतिशील)',
          diagnosticSummary: `${name} १ से १०० की संख्याएं जानता है, लेकिन हासिल वाले जोड़ और उधार वाले घटाव में सटीकता बढ़ाने की आवश्यकता है।`,
          actionPlan: [
            'इकाई और दहाई को अलग रंगों से दर्शाकर १०० तक हासिल वाले जोड़ का अभ्यास कराएं।',
            '१ दहाई = १० इकाई समझाकर उधार वाले घटाव का क्रमबद्ध अभ्यास कराएं।',
            '१०० तक के दैनिक जीवन से जुड़े जोड़ और घटाव के शाब्दिक प्रश्न हल कराएं।',
          ],
          recommendedActivities: ['जादुई जोड़', 'दहाई तोड़ने की कार्यशाला', 'जोड़ खजाना ताला'],
        };
      }
      return {
        studentName: name,
        category: 'NIPUN (निपुण)',
        diagnosticSummary: `${name} ने कक्षा २ के १ से १०० संख्या ज्ञान और हासिल-उधार वाले जोड़-घटाव में उत्कृष्ट दक्षता प्राप्त की है।`,
        actionPlan: [
          'कक्षा में गणित मार्गदर्शक बनाकर मित्रों को हासिल व उधार समझाने के लिए प्रेरित करें।',
          '१०० तक के दो-चरणीय जोड़ और घटाव की व्यावहारिक पहेलियां दें।',
          'मानसिक गणना और छूटी संख्या खोजने की गतिविधियां कराएं।',
        ],
        recommendedActivities: ['संख्या कार्यशाला', 'जोड़ खजाना ताला', 'दहाई तोड़ने की कार्यशाला'],
      };
    }

    // Classes 3, 4, 5 (Hindi)
    if (cat === 'UDAYMAN') {
      return {
        studentName: name,
        category: 'UDAYMAN (उदयमान)',
        diagnosticSummary: `${name} को स्थानीय मान तथा चारों मूलभूत संक्रियाओं (जोड़, घटाव, गुणा, भाग) की बुनियादी समझ स्पष्ट करने की आवश्यकता है।`,
        actionPlan: [
          'स्थानीय मान चार्ट से संख्या विस्तार तथा जोड़-घटाव का प्रतिदिन अभ्यास कराएं।',
          'समान समूह और पंक्ति-स्तंभ बनाकर गुणा की अवधारणा स्पष्ट करें।',
          'वस्तुओं के बराबर बंटवारे द्वारा भाग की प्रत्यक्ष समझ विकसित करें।',
        ],
        recommendedActivities: ['संख्या कार्यशाला', 'फूलों की क्यारी', 'टॉफी बंटवारा'],
      };
    }
    if (cat === 'PRAGATISHEEL') {
      return {
        studentName: name,
        category: 'PRAGATISHEEL (प्रगतिशील)',
        diagnosticSummary: `${name} बुनियादी गणनाएं समझता है, लेकिन हासिल-उधार वाले सवालों तथा गुणा व भाग में सटीकता बढ़ाने की आवश्यकता है।`,
        actionPlan: [
          'हासिल और उधार वाले सवालों में स्थानीय मान के अनुसार सही स्तंभ लेखन का अभ्यास कराएं।',
          'पहाड़े और समूह गिनती से गुणा तथा पूर्ण भाग में गति बढ़ाएं।',
          'दैनिक जीवन से जुड़े व्यावहारिक शाब्दिक प्रश्नों का अभ्यास कराएं।',
        ],
        recommendedActivities: ['कपकेक फैक्ट्री', 'पशु सफारी समूह', 'दहाई तोड़ने की कार्यशाला'],
      };
    }
    return {
      studentName: name,
      category: 'NIPUN (निपुण)',
      diagnosticSummary: `${name} ने अपनी कक्षा की सभी दक्षताओं (संख्या ज्ञान, जोड़, घटाव, गुणा और भाग) में महारत हासिल की है।`,
      actionPlan: [
        'कक्षा में गणित मार्गदर्शक बनाकर अन्य मित्रों की सहायता के लिए प्रेरित करें।',
        'बहु-चरणीय व्यावहारिक समस्याओं और पहेलियों को हल करने के अवसर दें।',
        'गुणा मशीन और भाग पुल जैसी चुनौतीपूर्ण गतिविधियों में भाग लेने के लिए प्रेरित करें।',
      ],
      recommendedActivities: ['गुणा मशीन', 'भाग पुल', 'जोड़ खजाना ताला'],
    };
  }

  // English
  if (isBalvatika) {
    if (cat === 'UDAYMAN') {
      return {
        studentName: name,
        category: 'UDAYMAN',
        diagnosticSummary: `${name} needs hands-on counting practice (1–20) with concrete objects to build strong number recognition and simple joining/take-away skills within 10.`,
        actionPlan: [
          'Practice daily 10-minute one-to-one counting (1–20) using fruits, beads, or blocks.',
          'Reinforce before, between, and after number sequences using a floor number track.',
          'Demonstrate simple addition and take-away subtraction within 10 using physical counters.',
        ],
        recommendedActivities: ['Count & Collect', 'Number Train', 'Take-Away Jungle'],
      };
    }
    if (cat === 'PRAGATISHEEL') {
      return {
        studentName: name,
        category: 'PRAGATISHEEL',
        diagnosticSummary: `${name} recognizes numbers 1–20 well, and is building confidence in comparing quantities and solving concrete addition and subtraction within 10.`,
        actionPlan: [
          'Use balance scale comparisons to strengthen greater, lesser, and equal concepts (1–20).',
          'Practice forward and backward hopping on a 1–10 number line for addition and subtraction.',
          'Connect joining and take-away stories to everyday classroom objects and toys.',
        ],
        recommendedActivities: ['Frog Jump', 'Backward Hop', 'Number Workshop'],
      };
    }
    return {
      studentName: name,
      category: 'NIPUN',
      diagnosticSummary: `${name} has mastered Balvatika counting (1–20), number comparisons, and concrete addition and subtraction within 10.`,
      actionPlan: [
        'Invite the student to lead group counting games and help classmates identify numbers.',
        'Provide fun missing-number sequence puzzles within 1–20.',
        'Encourage joyful oral addition and take-away story challenges within 10.',
      ],
      recommendedActivities: ['Count & Collect', 'Frog Jump', 'Addition Treasure Lock'],
    };
  }

  if (isClass1) {
    if (cat === 'UDAYMAN') {
      return {
        studentName: name,
        category: 'UDAYMAN',
        diagnosticSummary: `${name} requires concrete manipulatives (ten-frames and bead strings) to solidify numbers 1–50, Tens & Ones place value, and simple addition/subtraction without carrying or borrowing.`,
        actionPlan: [
          'Spend 10 minutes daily bundling groups of ten and loose ones for numbers 1–50.',
          'Use number line hopping to visualize simple addition and subtraction within 50 (no carrying/borrowing).',
          'Pair with a peer buddy for guided number recognition and sequence games.',
        ],
        recommendedActivities: ['Count & Collect', 'Frog Jump', 'Take-Away Jungle'],
      };
    }
    if (cat === 'PRAGATISHEEL') {
      return {
        studentName: name,
        category: 'PRAGATISHEEL',
        diagnosticSummary: `${name} understands numbers 1–50, and needs targeted practice expanding 2-digit numbers and solving column addition and subtraction within 50 (without carrying or borrowing).`,
        actionPlan: [
          'Practice expanding 2-digit numbers up to 50 into Tens and Ones (e.g., 34 = 30 + 4).',
          'Align Tens and Ones columns neatly when solving simple addition and subtraction within 50.',
          'Reinforce before, between, after, and greater/lesser comparisons across 1–50.',
        ],
        recommendedActivities: ['Number Train', 'Magic Merge', 'Backward Hop'],
      };
    }
    return {
      studentName: name,
      category: 'NIPUN',
      diagnosticSummary: `${name} has mastered all Class 1 FLN competencies: numbers 1–50, Tens & Ones place value, and simple addition and subtraction within 50.`,
      actionPlan: [
        'Encourage peer mentoring to explain Tens and Ones expansion to classmates.',
        'Offer everyday story problems involving simple addition and subtraction within 50.',
        'Challenge the student with missing-number and sequence puzzles up to 50.',
      ],
      recommendedActivities: ['Number Workshop', 'Addition Treasure Lock', 'Backward Hop'],
    };
  }

  if (isClass2) {
    if (cat === 'UDAYMAN') {
      return {
        studentName: name,
        category: 'UDAYMAN',
        diagnosticSummary: `${name} needs visual base-10 models to build fluency with numbers 1–100, Tens & Ones place value, and two-digit addition and subtraction.`,
        actionPlan: [
          'Use base-10 rods and unit cubes daily to represent and expand numbers up to 100.',
          'Practice forward and backward number line jumps for addition and subtraction within 100.',
          'Color-code Tens and Ones columns to prevent place-value alignment errors.',
        ],
        recommendedActivities: ['Number Train', 'Frog Jump', 'Take-Away Jungle'],
      };
    }
    if (cat === 'PRAGATISHEEL') {
      return {
        studentName: name,
        category: 'PRAGATISHEEL',
        diagnosticSummary: `${name} grasps numbers 1–100 well, but needs focused practice with carrying in addition and borrowing in subtraction within 100.`,
        actionPlan: [
          'Color-code Ones and Tens columns during two-digit addition with carrying (up to 100).',
          'Demonstrate trading 1 Ten for 10 Ones using blocks to master subtraction with borrowing.',
          'Introduce short daily shopping word problems combining addition and subtraction within 100.',
        ],
        recommendedActivities: ['Magic Merge', 'Regrouping Workshop', 'Addition Treasure Lock'],
      };
    }
    return {
      studentName: name,
      category: 'NIPUN',
      diagnosticSummary: `${name} has mastered Class 2 competencies: numbers 1–100, place value, and addition/subtraction with carrying and borrowing.`,
      actionPlan: [
        'Encourage peer mentoring to help classmates with carrying and borrowing steps.',
        'Assign two-step addition and subtraction story puzzles within 100.',
        'Build mental math fluency with missing-addend lock puzzles.',
      ],
      recommendedActivities: ['Number Workshop', 'Addition Treasure Lock', 'Regrouping Workshop'],
    };
  }

  // Classes 3, 4, 5 (English)
  if (cat === 'UDAYMAN') {
    return {
      studentName: name,
      category: 'UDAYMAN',
      diagnosticSummary: `${name} requires structured visual scaffolding for place value and foundational practice across grade-level addition, subtraction, multiplication, and exact division.`,
      actionPlan: [
        'Reinforce place value expanded form and column alignment for multi-digit addition and subtraction.',
        'Use equal groups and array visuals to build conceptual understanding of multiplication.',
        'Practice equal sharing models to connect division directly to multiplication facts.',
      ],
      recommendedActivities: ['Number Workshop', 'Flower Array Garden', 'Candy Sharing Party'],
    };
  }
  if (cat === 'PRAGATISHEEL') {
    return {
      studentName: name,
      category: 'PRAGATISHEEL',
      diagnosticSummary: `${name} grasps core operations well, but needs targeted practice with regrouping accuracy as well as multiplication and exact division fluency.`,
      actionPlan: [
        'Color-code place values during column carrying and borrowing to eliminate alignment slips.',
        'Reinforce grade-level multiplication facts and step-by-step exact division through 5-minute daily drills.',
        'Practice two-step real-world word problems mixing all four operations within the grade number range.',
      ],
      recommendedActivities: ['Cupcake Factory', 'Animal Grouping Safari', 'Regrouping Workshop'],
    };
  }
  return {
    studentName: name,
    category: 'NIPUN',
    diagnosticSummary: `${name} has mastered all grade-level FLN competencies across numeracy, addition, subtraction, multiplication, and exact division.`,
    actionPlan: [
      'Encourage peer mentoring to strengthen leadership and mathematical articulation.',
      'Assign multi-step math riddles, estimation challenges, and mental math puzzles within grade bounds.',
      'Promote the student to advanced problem-solving rounds in Multiplication Machine and Division Bridge.',
    ],
    recommendedActivities: ['Multiplication Machine', 'Division Bridge', 'Addition Treasure Lock'],
  };
}

// 7. AI Tutor Chat Endpoint for Learn Section
app.post('/api/gemini/tutor-chat', async (req, res) => {
  const { message, standard, language, conversationHistory } = req.body;
  const lang = language || 'en';
  const profile = getSyllabusProfile(standard, standard);

  // 1. Check if user asked a direct math expression or key concept
  const directMathReply = solveMathQuery(message || '', lang);
  if (directMathReply) {
    return res.json({ success: true, reply: directMathReply });
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const hasValidKey = apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.length > 10;

  if (hasValidKey) {
    try {
      let langInstruction = 'Write in warm, clear, simple, child-friendly English with playful emojis.';
      if (lang === 'gu') {
        langInstruction =
          'CRITICAL MANDATORY RULE: You MUST write the ENTIRE reply ONLY in pure GUJARATI (ગુજરાતી લિપિ). Do NOT use any English words. Use Gujarati numerals (૦,૧,૨,૩,૪,૫,૬,૭,૮,૯) for all numbers.';
      } else if (lang === 'hi') {
        langInstruction =
          'CRITICAL MANDATORY RULE: You MUST write the ENTIRE reply ONLY in pure HINDI (देवनागरी लिपि). Do NOT use any English words. Use Hindi numerals (०,१,२,३,४,५,६,७,८,९) for all numbers.';
      }

      const historyPrompt = Array.isArray(conversationHistory)
        ? conversationHistory.slice(-4).map((h: any) => `${h.sender === 'user' ? 'Child' : 'Tutor'}: ${h.text}`).join('\n')
        : '';

      const prompt = `You are "GanitMitra AI Tutor", a loving, encouraging, playful primary school math companion for an Indian child in ${profile.stdId === 'balvatika' ? 'Balvatika' : `Standard ${profile.stdId}`}.
${langInstruction}

STRICT CLASS SYLLABUS BOUNDARY:
- Allowed topics ONLY: ${profile.allowedTopics.join(', ')}
- Syllabus scope: ${profile.syllabusDescription}
${profile.forbiddenTopics.length > 0 ? `- NOT in this class's syllabus (do NOT introduce or suggest practicing these): ${profile.forbiddenTopics.join(', ')}` : ''}

Recent context:
${historyPrompt}

Child asks: "${message}"

Task:
Respond in 2-3 short, loving, easy-to-understand sentences explaining the math concept step-by-step within the child's syllabus level with zero technical jargon. Use concrete examples like apples, frog hops, or counting blocks. Include cheerful emojis!`;

      // 3.5 second fast timeout race so the user NEVER gets stuck or experiences lag
      const apiCall = ai.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: prompt,
      });

      const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('TIMEOUT')), 3500));
      const response: any = await Promise.race([apiCall, timeoutPromise]);

      if (response?.text) {
        return res.json({ success: true, reply: response.text });
      }
    } catch (error: any) {
      console.log('Gemini tutor-chat call graceful fallback:', error?.message);
    }
  }

  // Smart Pedagogical Fallback based on class syllabus & language
  let reply =
    profile.stdId === 'balvatika'
      ? `Great question! Count slowly step by step using apples, fingers, or the number line! Keep practicing! 🌟`
      : `Great question! Step by step: break numbers into Tens and Ones or use the number line! Keep practicing! 🌟`;
  if (lang === 'gu') {
    reply =
      profile.stdId === 'balvatika'
        ? `ખૂબ સરસ પ્રશ્ન! "${message}" વિશે: ફળો, આંગળીઓ અથવા સંખ્યારેખાની મદદથી ધીમે ધીમે ગણતરી કરવાથી ગણિત ખૂબ સરળ બની જાય છે! 🌟`
        : `ખૂબ સરસ પ્રશ્ન! "${message}" વિશે: એકમ અને દશકની સ્થાનકિંમત પ્રમાણે પગથિયાં પાડીને અથવા મણકા ઘોડીની મદદથી ગણતરી કરવાથી દાખલા ખુબ સરળ બની જાય છે! 🌟`;
  } else if (lang === 'hi') {
    reply =
      profile.stdId === 'balvatika'
        ? `बहुत बढ़िया प्रश्न! "${message}" के लिए: फलों, उंगलियों या संख्या रेखा की मदद से धीरे-धीरे गिनती करने से गणित बहुत आसान हो जाता है! 🌟`
        : `बहुत बढ़िया प्रश्न! "${message}" के लिए: स्थानीय मान और गिनतारे की सहायता से संख्या को इकाई और दहाई में बांटकर हल करने से गणित आसान हो जाता है! 🌟`;
  }
  return res.json({ success: true, reply });
});

// 7b. AI Tutor Audio Transcription Endpoint (gemini-3.5-transcribe)
app.post('/api/gemini/transcribe-audio', async (req, res) => {
  const { audioBase64, mimeType, language } = req.body || {};
  if (!audioBase64 || typeof audioBase64 !== 'string') {
    return res.status(400).json({ success: false, error: 'Missing audio data' });
  }

  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const hasValidKey = apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.length > 10;
  if (!hasValidKey) {
    return res.status(503).json({
      success: false,
      fallbackToBrowserSpeech: true,
      error: 'Audio transcription service is not configured.',
    });
  }

  const rawMime = typeof mimeType === 'string' ? mimeType.split(';')[0].trim().toLowerCase() : 'audio/webm';
  const allowedMimes = new Set(['audio/webm', 'audio/mp4', 'audio/mpeg', 'audio/mp3', 'audio/ogg', 'audio/wav', 'audio/x-m4a']);
  const safeMime = allowedMimes.has(rawMime) ? rawMime : 'audio/webm';
  const lang = language || 'en';

  const langHint =
    lang === 'gu'
      ? 'The speaker is a primary school student speaking in Gujarati (or Gujarati with math numbers). Transcribe accurately in Gujarati script, returning ONLY the spoken question text with no extra commentary.'
      : lang === 'hi'
      ? 'The speaker is a primary school student speaking in Hindi (or Hindi with math numbers). Transcribe accurately in Devanagari Hindi script, returning ONLY the spoken question text with no extra commentary.'
      : 'The speaker is a primary school student asking a math question in English. Transcribe accurately, returning ONLY the spoken question text with no extra commentary.';

  try {
    const audioPart = {
      inlineData: {
        mimeType: safeMime,
        data: audioBase64,
      },
    };

    const response = await ai.models.generateContent({
      model: 'gemini-3.5-transcribe',
      contents: {
        parts: [audioPart, { text: `Transcribe this audio clearly. ${langHint}` }],
      },
    });

    const transcript = (response.text || '').trim();
    if (!transcript) {
      return res.status(422).json({
        success: false,
        error: 'Could not detect clear speech in the recording.',
      });
    }

    return res.json({ success: true, text: transcript });
  } catch (error: any) {
    console.error('Gemini audio transcription error:', error?.message || error);
    return res.status(502).json({
      success: false,
      fallbackToBrowserSpeech: true,
      error: error?.message || 'Audio transcription failed.',
    });
  }
});

// 8. AI Remedial Action Plan Endpoint for Teacher Portal (Strictly Syllabus-Scoped per Class)
app.post('/api/gemini/remedial-plan', async (req, res) => {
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
    language,
  } = req.body;
  const lang = language || 'en';
  const name = studentName || 'Student';
  const cat = category || 'UDAYMAN';
  const profile = getSyllabusProfile(standardId, standard);

  // Strictly filter topicBreakdown to ONLY topics included in this class's syllabus
  const syllabusTopicBreakdown: Record<string, any> = {};
  profile.allowedTopics.forEach((topic) => {
    if (topicBreakdown && topicBreakdown[topic] !== undefined) {
      syllabusTopicBreakdown[topic] = topicBreakdown[topic];
    }
  });

  const syllabusEvalBreakdown: Record<string, any> = {};
  if (evalTopicBreakdown && typeof evalTopicBreakdown === 'object') {
    profile.allowedTopics.forEach((topic) => {
      if (evalTopicBreakdown[topic] !== undefined) {
        syllabusEvalBreakdown[topic] = evalTopicBreakdown[topic];
      }
    });
  }

  // 1. Attempt Gemini 3.8 Flash with fast 3.5s race
  const apiKey = (process.env.GEMINI_API_KEY || '').trim();
  const hasValidKey = apiKey && apiKey !== 'MY_GEMINI_API_KEY' && apiKey.length > 10;

  if (hasValidKey) {
    try {
      const prompt = `You are an expert NIPUN Bharat primary school mathematics coach creating a remedial action plan.
Student: ${name}
Class: ${standard} (Standard ID: ${profile.stdId})
Category: ${cat} (Overall Progress Score: ${score}%, Learn Quiz: ${learnQuizScore ?? 'N/A'}%, Evaluation Accuracy: ${accuracy}%)

CRITICAL SYLLABUS BOUNDARY (MUST OBEY 100%):
- Allowed Syllabus Topics ONLY: ${profile.allowedTopics.join(', ')}
- Exact Syllabus Scope: ${profile.syllabusDescription}
${
  profile.forbiddenTopics.length > 0
    ? `- STRICTLY FORBIDDEN (NOT IN THIS CLASS'S SYLLABUS — NEVER mention, assess, or recommend): ${profile.forbiddenTopics.join(', ')}`
    : ''
}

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
        model: 'gemini-3.8-flash',
        contents: prompt,
        config: { responseMimeType: 'application/json' },
      });

      const timeoutPromise = new Promise((_, reject) => setTimeout(() => reject(new Error('TIMEOUT')), 3500));
      const response: any = await Promise.race([apiCall, timeoutPromise]);

      if (response?.text) {
        const parsed = JSON.parse(response.text);
        const combinedText = [
          parsed.diagnosticSummary || '',
          ...(Array.isArray(parsed.actionPlan) ? parsed.actionPlan : []),
          ...(Array.isArray(parsed.recommendedActivities) ? parsed.recommendedActivities : []),
        ].join(' ');

        // Defense-in-depth: ensure the generated plan never mentions any out-of-syllabus topic
        const violatesSyllabus = profile.forbiddenPatterns.some((rx) => rx.test(combinedText));
        if (!violatesSyllabus) {
          return res.json({ success: true, plan: parsed });
        }
        console.log(`Gemini remedial-plan violated syllabus boundary for std ${profile.stdId}; using syllabus-safe plan.`);
      }
    } catch (err: any) {
      console.log('Gemini remedial-plan graceful fallback:', err?.message);
    }
  }

  // 2. High-quality Syllabus-Safe Pedagogical Remedial Plan Fallback by Class, Category & Language
  const plan = buildSyllabusFallbackPlan(name, profile, cat, lang);
  return res.json({ success: true, plan });
});

// Serve frontend in production or setup Vite in dev
async function startServer() {
  if (process.env.NODE_ENV === 'production') {
    app.use(express.static(path.join(__dirname, 'dist')));
    app.get('*', (req, res) => {
      res.sendFile(path.join(__dirname, 'dist', 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`GanitMitra Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer();

