import asyncio
import io
import json
import os
import re
import time
from dotenv import load_dotenv
import edge_tts
from fastapi import FastAPI, HTTPException
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles
from google import genai
from google.genai import types
from pydantic import BaseModel

load_dotenv()

app = FastAPI(title="BakBak AI")
app.mount("/static", StaticFiles(directory="static"), name="static")


class DialogueRequest(BaseModel):
    topic: str
    language: str = "Hindi"
    mode: str = "Funny"


class InterruptRequest(BaseModel):
    topic: str
    user_message: str
    language: str = "Hindi"
    mode: str = "Funny"
    previous_dialogues: list[dict] = []


class TTSRequest(BaseModel):
    text: str
    speaker: str = "Character 1"
    mood: str = "neutral"
    language: str = "Hindi"
    mode: str = "Funny"


def pick_voice(speaker: str, language: str) -> str:
    lang = (language or "").lower()
    if lang == "english":
        return "en-US-JennyNeural" if speaker == "Character 2" else "en-US-AriaNeural"
    return "hi-IN-SwaraNeural"


def mood_to_rate(speaker: str, mood: str, mode: str = "Funny") -> str:
    m = (mood or "neutral").lower()
    active_mode = (mode or "funny").lower()

    if speaker == "Character 1":
        base = -3 if active_mode in ("funny", "roast") else -2
    else:
        base = 5 if active_mode in ("funny", "roast") else 7

    if m == "funny":
        base += 2
    elif m == "shocked":
        base += 4
    elif m == "angry":
        base += 3

    base = max(-15, min(18, base))
    return f"{base:+d}%"


def mode_config(mode: str) -> tuple[int, str]:
    m = (mode or "funny").strip().lower()
    if m in ("roast", "funny"):
        return (
            6,
            "Keep each line short and punchy (7 to 11 words max) with a steady, clear, and well-paced delivery so jokes land cleanly and take around 40-45 seconds without rushing.",
        )
    if m in ("podcast", "story"):
        return (
            16,
            "Create a fuller, richer progression with setup, middle points/twists, and conclusion. Keep each line around 10 to 16 words so it feels like a proper story or podcast discussion.",
        )
    return (
        8,
        "Keep each line natural and crisp (7 to 12 words max) with smooth back-and-forth flow.",
    )


@app.get("/")
def home():
    return FileResponse("static/index.html")


@app.get("/health")
def health_check():
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    is_set = bool(api_key and api_key != "यहाँ_अपनी_API_KEY_डालें")
    return {"status": "ok", "project": "BakBak AI", "gemini_key_configured": is_set}


@app.post("/api/generate-dialogue")
def generate_dialogue(req: DialogueRequest):
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "यहाँ_अपनी_API_KEY_डालें":
        raise HTTPException(
            status_code=400,
            detail=".env फाइल में GEMINI_API_KEY सेट नहीं है।",
        )

    client = genai.Client(api_key=api_key)
    line_count, pace_instruction = mode_config(req.mode)

    prompt = (
        f"Create an engaging {line_count}-line conversation between two characters "
        f"named 'Character 1' and 'Character 2' on the topic: '{req.topic}'.\n"
        f"Language: {req.language}\n"
        f"Tone/Mode: {req.mode}\n"
        f"Alternate turns naturally between Character 1 and Character 2.\n"
        f"{pace_instruction}"
    )

    response_schema = {
        "type": "ARRAY",
        "description": "List of dialogue turns between Character 1 and Character 2.",
        "items": {
            "type": "OBJECT",
            "properties": {
                "speaker": {
                    "type": "STRING",
                    "enum": ["Character 1", "Character 2"],
                },
                "mood": {
                    "type": "STRING",
                    "enum": ["funny", "shocked", "angry", "neutral"],
                },
                "line": {
                    "type": "STRING",
                },
            },
            "required": ["speaker", "mood", "line"],
        },
    }

    models_to_try = ["gemini-3.5-flash-lite", "gemini-3.6-flash"]
    last_error = None

    for model_name in models_to_try:
        for _ in range(2):
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=response_schema,
                    ),
                )
                dialogues = json.loads(response.text)
                return {
                    "topic": req.topic,
                    "language": req.language,
                    "mode": req.mode,
                    "line_count": len(dialogues),
                    "dialogues": dialogues,
                }
            except Exception as e:
                last_error = str(e)
                if "503" in last_error or "UNAVAILABLE" in last_error:
                    time.sleep(1.5)
                    continue
                break

    raise HTTPException(status_code=500, detail=f"डायलॉग जनरेट करने में एरर: {last_error}")


@app.post("/api/interrupt-dialogue")
def interrupt_dialogue(req: InterruptRequest):
    api_key = os.getenv("GEMINI_API_KEY", "").strip()
    if not api_key or api_key == "यहाँ_अपनी_API_KEY_डालें":
        raise HTTPException(
            status_code=400,
            detail=".env फाइल में GEMINI_API_KEY सेट नहीं है।",
        )

    clean_msg = (req.user_message or "").strip()
    if not clean_msg:
        raise HTTPException(status_code=400, detail="आपकी बात खाली है।")

    client = genai.Client(api_key=api_key)
    _, pace_instruction = mode_config(req.mode)

    recent_turns = (req.previous_dialogues or [])[-4:]
    context_text = "\n".join(
        f"{t.get('speaker', 'Character')}: {t.get('line', '')}" for t in recent_turns
    )

    prompt = (
        f"Two characters ('Character 1' and 'Character 2') were talking about '{req.topic}'.\n"
        f"Recent lines:\n{context_text or 'None yet'}\n\n"
        f"Now the human user jumped in and said: '{clean_msg}'\n"
        f"Create a 4-line response where Character 1 and Character 2 react directly to the user's message "
        f"and keep the conversation going.\n"
        f"Language: {req.language}\n"
        f"Tone/Mode: {req.mode}\n"
        f"Alternate turns naturally between Character 1 and Character 2.\n"
        f"{pace_instruction}"
    )

    response_schema = {
        "type": "ARRAY",
        "description": "List of 4 dialogue turns reacting to the user's interruption.",
        "items": {
            "type": "OBJECT",
            "properties": {
                "speaker": {
                    "type": "STRING",
                    "enum": ["Character 1", "Character 2"],
                },
                "mood": {
                    "type": "STRING",
                    "enum": ["funny", "shocked", "angry", "neutral"],
                },
                "line": {
                    "type": "STRING",
                },
            },
            "required": ["speaker", "mood", "line"],
        },
    }

    models_to_try = ["gemini-3.5-flash-lite", "gemini-3.6-flash"]
    last_error = None

    for model_name in models_to_try:
        for _ in range(2):
            try:
                response = client.models.generate_content(
                    model=model_name,
                    contents=prompt,
                    config=types.GenerateContentConfig(
                        response_mime_type="application/json",
                        response_schema=response_schema,
                    ),
                )
                dialogues = json.loads(response.text)
                return {
                    "topic": req.topic,
                    "user_message": clean_msg,
                    "dialogues": dialogues,
                }
            except Exception as e:
                last_error = str(e)
                if "503" in last_error or "UNAVAILABLE" in last_error:
                    time.sleep(1.5)
                    continue
                break

    raise HTTPException(status_code=500, detail=f"रिस्पॉन्स जनरेट करने में एरर: {last_error}")


@app.post("/api/tts")
async def text_to_speech(req: TTSRequest):
    clean_text = (req.text or "").strip()
    if not clean_text:
        raise HTTPException(status_code=400, detail="बोलने के लिए टेक्स्ट खाली है।")

    voice = pick_voice(req.speaker, req.language)
    rate = mood_to_rate(req.speaker, req.mood, req.mode)

    cleaned_variant = re.sub(r"[^\w\s\u0900-\u097F.,!?-]", " ", clean_text)
    cleaned_variant = re.sub(r"\s+", " ", cleaned_variant).strip()

    candidates = [clean_text]
    if cleaned_variant and cleaned_variant != clean_text:
        candidates.append(cleaned_variant)

    last_error = None
    for text_variant in candidates:
        for attempt in range(3):
            try:
                communicate = edge_tts.Communicate(
                    text=text_variant,
                    voice=voice,
                    rate=rate,
                )
                audio_buffer = io.BytesIO()
                async for chunk in communicate.stream():
                    if chunk["type"] == "audio":
                        audio_buffer.write(chunk["data"])

                audio_bytes = audio_buffer.getvalue()
                if audio_bytes and len(audio_bytes) > 200:
                    print(f"[TTS OK] speaker={req.speaker} mode={req.mode} rate={rate} bytes={len(audio_bytes)}")
                    return Response(content=audio_bytes, media_type="audio/mpeg")

                last_error = "Audio stream empty or too short"
            except Exception as e:
                last_error = str(e)
                print(f"[TTS ERR] speaker={req.speaker} try={attempt + 1}: {last_error}")

            await asyncio.sleep(0.35)

    raise HTTPException(status_code=500, detail=f"TTS एरर: {last_error}")