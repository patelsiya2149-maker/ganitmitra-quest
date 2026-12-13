# GanitMitra Quest — AI Math Evaluator (Offline Guide)
### NIPUN Bharat Foundational Literacy and Numeracy (FLN)

---

## 🌟 Overview
**GanitMitra Quest** is a complete, kid-friendly, interactive trilingual (English, Gujarati, Hindi) mathematics learning, gaming, and evaluation web platform built for Balvatika and Classes 1 to 5.

This offline package is completely self-contained. All sound effects (synthesized via Web Audio API), interactive games, drawing scratchpad (HTML5 Canvas), math curriculum generators, NIPUN certificate generation, and teacher analytics work **100% offline without requiring internet access**!

---

## 🚀 How to Run Offline (Step-by-Step)

### Step 1: Install Node.js (If not already installed)
- Download and install the free Node.js LTS version (v18 or newer) from [https://nodejs.org](https://nodejs.org).
- To verify installation, open your Terminal (Mac/Linux) or Command Prompt (Windows) and type:
  ```bash
  node -v
  npm -v
  ```

### Step 2: Extract the ZIP Archive
- Extract `ganitmitra-quest-offline.zip` to any folder on your computer (e.g., `Desktop/ganitmitra-quest`).

### Step 3: Open Terminal in the Extracted Folder
- **Windows**: Open the folder in File Explorer, type `cmd` in the address bar at the top, and press Enter.
- **Mac / Linux**: Open Terminal and navigate to the folder:
  ```bash
  cd path/to/ganitmitra-quest
  ```

### Step 4: Install Dependencies (Only once)
Run the following command while connected to internet for the initial package download:
```bash
npm install
```

### Step 5: Start the Offline Application
Whenever you want to use the application (with or without internet):
```bash
npm run dev
```

### Step 6: Open the App in your Web Browser
Open Chrome, Edge, Firefox, or Safari and visit:
👉 **`http://localhost:3000`**

That's it! The application is running locally on your computer.

---

## 📁 Project Structure
- `/src/components/`:
  - `Navbar.tsx` — Trilingual switcher, sound controls, student stats, portal tabs.
  - `StudentLogin.tsx` — Kid-friendly avatar login for Balvatika and Classes 1 to 5.
  - `LearnSection.tsx` — Interactive Hands-On Learning Lab & mannered solutions.
  - `GameZone/`:
    - `GameZone.tsx` — 5 adventure worlds with star quest tracking.
    - `ActiveGameModal.tsx` — Tactile games (Frog Jump, Jungle Bananas, Candy Sharing, Flower Arrays, Train Sequences, etc.).
    - `NumberPad.tsx` — Large touch-friendly numeral pad.
  - `EvaluationSection.tsx` — 30-mark quiz, NIPUN Category evaluation, answer key, and printable official certificates.
  - `RoughWorkScratchpad.tsx` — Drawing scratchpad with pencil, colored pens, eraser, and notebook grid.
  - `TeacherDashboard.tsx` — Teacher analytics with UDAYMAN (Red), PRAGATISHEEL (Yellow/Orange), and NIPUN (Green) categories.
- `/src/utils/`:
  - `i18n.ts` — English, Gujarati (૦-૯), and Hindi (०-९) digit conversion and translations.
  - `audio.ts` — Built-in zero-dependency Web Audio API sound synthesizer and speech narrator.
  - `mathCurriculum.ts` — Standard-wise constraints and 30-mark evaluation generator.
- `server.ts` — Express full-stack server with Vite middleware and persistent JSON storage.

---

## 🔑 Passcodes & Demo Logins
- **Teacher Portal Passcode**: `nipun2026`
- **Demo Students**:
  - *Aarav Sharma* (Balvatika, Roll: 01)
  - *Diya Patel* (Class 1, Roll: 05)
  - *Rohan Mehta* (Class 2, Roll: 12)
  - *Ananya Verma* (Class 4, Roll: 03)

---

## 💡 Running Without an AI API Key
The application includes intelligent built-in pedagogical fallbacks for all AI endpoints (`/api/gemini/explain`, `/api/gemini/generate-problem`, and `/api/gemini/remedial-plan`). Everything runs seamlessly locally even without a Google Gemini API key! If you do have a key, simply add it to `.env`:
```env
GEMINI_API_KEY="your_api_key_here"
```
