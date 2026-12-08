
# BakBak AI — Interactive Dual-Character AI Conversation Studio

BakBak AI is an interactive web application where two AI characters hold dynamic, mood-driven conversations on any topic. Users can also jump into the conversation using voice or text (`Talk` mode) to trigger real-time reactions and twists.

## Key Features

- **Dual-Character AI Dialogue:** Generates multi-turn scripts between two distinct characters for any user-provided topic.
- **Language & Mood Control:** Supports multiple languages and conversation modes (such as Funny, Shocked, Angry, and Neutral).
- **Voice & Audio Playback:** Plays character lines with distinct voice settings and falls back smoothly to browser speech synthesis when needed.
- **Live Interruption (`Talk` Mode):** Lets users speak or type mid-conversation so characters react to what was said.
- **Mood-Based Face Animations:** Updates the character emoji and smooth scale pulse animation inside the avatar circle based on active mood and state (`speaking`, `listening`, `reacting`, `idle`).
- **Clean Session Handling:** Manages `Start`, `Stop`, and `Talk` transitions while clearing previous audio and timers to avoid overlapping playback.

## Tech Stack

- **Backend:** Python, FastAPI, Uvicorn
- **AI & Audio:** Generative AI Dialogue API, Text-to-Speech (`/api/tts`)
- **Frontend:** HTML5, CSS3, Vanilla JavaScript, Web Speech API

## Project Structure

```text
BakBak_Ai/
├── main.py              # FastAPI server and API routes
├── requirement.txt      # Python dependencies
├── .env                 # Local environment variables (do not commit)
├── .gitignore           # Ignored files and folders for Git
└── static/
    ├── index.html       # Main UI markup and custom face scale animations
    ├── style.css        # Layout and card styling
    └── app.js           # Client state, audio playback, and Talk flow