import os
import sys
import uuid
import json
import threading
import subprocess
import numpy as np
import scipy.io.wavfile as wav
from flask import Flask, request, jsonify, render_template, send_file
from flask_cors import CORS
from faster_whisper import WhisperModel
from deep_translator import GoogleTranslator
from pydub import AudioSegment
from gtts import gTTS

# Force UTF-8
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
sys.stderr.reconfigure(encoding='utf-8', errors='replace')

app = Flask(__name__)
CORS(app)                                   # Allow React dev server (port 5173)
app.config['MAX_CONTENT_LENGTH'] = 100 * 1024 * 1024  # 100 MB upload limit

# Config
MODEL_SIZE   = "small"
TARGET_LANG  = "ur"   # Urdu — supported natively by gTTS
UPLOAD_DIR   = os.path.abspath("uploads")
OUTPUT_DIR   = os.path.abspath("outputs")

os.makedirs(UPLOAD_DIR, exist_ok=True)
os.makedirs(OUTPUT_DIR, exist_ok=True)

# In-memory job store  {job_id: {status, steps, result}}
jobs = {}
whisper_model = None
model_lock = threading.Lock()

def get_model():
    global whisper_model
    with model_lock:
        if whisper_model is None:
            whisper_model = WhisperModel(MODEL_SIZE, device="cpu", compute_type="int8")
    return whisper_model

def update_job(job_id, step, status, detail="", data=None):
    job = jobs.setdefault(job_id, {"steps": [], "result": None, "error": None})
    # Update or append step
    for s in job["steps"]:
        if s["step"] == step:
            s.update({"status": status, "detail": detail})
            if data:
                s["data"] = data
            return
    entry = {"step": step, "status": status, "detail": detail}
    if data:
        entry["data"] = data
    job["steps"].append(entry)

def run_pipeline(job_id, audio_path):
    try:
        # ── Step 1: Load audio ──────────────────────────────────────────
        update_job(job_id, 1, "running", "Loading audio file...")
        fs, audio_data = wav.read(audio_path)
        # Normalize to float32 if needed
        if audio_data.dtype != np.float32:
            audio_data = audio_data.astype(np.float32) / 32768.0
        if audio_data.ndim > 1:
            audio_data = audio_data[:, 0]
        max_amp = float(np.max(np.abs(audio_data)))
        update_job(job_id, 1, "done", f"Audio loaded. Max amplitude: {max_amp:.4f}")

        # ── Step 2: Transcribe ──────────────────────────────────────────
        update_job(job_id, 2, "running", "Whisper is transcribing your speech...")
        model = get_model()
        segments_gen, info = model.transcribe(
            audio_path,
            beam_size=5,
            word_timestamps=True,
            vad_filter=False,
        )
        segments = list(segments_gen)
        lang = info.language
        lang_prob = info.language_probability

        # Build structured timeline (same logic as pipeline.py)
        all_words = []
        for seg in segments:
            if seg.words:
                all_words.extend(seg.words)

        if not all_words:
            update_job(job_id, 2, "error", "No speech detected in audio.")
            jobs[job_id]["error"] = "No speech detected. Please speak clearly and try again."
            return

        structured = []
        current_words = []
        current_start = all_words[0].start
        prev_end = 0.0
        first = True

        for word in all_words:
            start, end, text = word.start, word.end, word.word.strip()
            gap = start if first else start - prev_end
            first = False
            if gap > 0.6 and current_words:
                full_text = " ".join(current_words)
                last_end = structured[-1]["end"] if structured else 0.0
                pre_silence = max(0, current_start - last_end)
                structured.append({
                    "type": "speech", "start": current_start, "end": prev_end,
                    "duration": prev_end - current_start,
                    "text": full_text, "pre_silence": pre_silence
                })
                current_words = []
                current_start = start
            current_words.append(text)
            prev_end = end

        if current_words:
            full_text = " ".join(current_words)
            last_end = structured[-1]["end"] if structured else 0.0
            pre_silence = max(0, current_start - last_end)
            structured.append({
                "type": "speech", "start": current_start, "end": prev_end,
                "duration": prev_end - current_start,
                "text": full_text, "pre_silence": pre_silence
            })

        full_transcript = " ".join(s["text"] for s in structured)
        update_job(job_id, 2, "done",
                   f"Detected language: {lang.upper()} ({lang_prob:.0%})",
                   data={"transcript": full_transcript, "segments": len(structured)})

        # ── Step 3: Translate ───────────────────────────────────────────
        update_job(job_id, 3, "running", "Translating to Urdu...")
        translator = GoogleTranslator(source="auto", target=TARGET_LANG)
        for item in structured:
            if item["type"] == "speech":
                item["translated_text"] = translator.translate(item["text"])

        full_translation = " ".join(
            s.get("translated_text", "") for s in structured if s["type"] == "speech"
        )
        update_job(job_id, 3, "done", "Translation complete.",
                   data={"translation": full_translation})

        # ── Step 4: TTS (gTTS — native Urdu support) ────────────────────
        update_job(job_id, 4, "running", "Generating Urdu speech with Google TTS...")

        for i, item in enumerate(structured):
            if item["type"] == "speech":
                text = item.get("translated_text", "")
                if not text:
                    continue
                try:
                    mp3_file = os.path.join(OUTPUT_DIR, f"{job_id}_seg_{i}.mp3")
                    seg_file = os.path.join(OUTPUT_DIR, f"{job_id}_seg_{i}.wav")
                    # Generate Urdu speech as MP3 then convert to WAV
                    tts = gTTS(text=text, lang="ur", slow=False)
                    tts.save(mp3_file)
                    audio_seg = AudioSegment.from_mp3(mp3_file)
                    audio_seg.export(seg_file, format="wav")
                    item["audio_file"] = seg_file
                except Exception as tts_err:
                    update_job(job_id, 4, "error", f"gTTS error: {tts_err}")
                    jobs[job_id]["error"] = str(tts_err)
                    return

        update_job(job_id, 4, "done", "All Urdu TTS segments generated.")

        # ── Step 5: Assemble ────────────────────────────────────────────
        update_job(job_id, 5, "running", "Assembling final audio with pauses...")
        final_audio = AudioSegment.empty()
        for item in structured:
            if item["type"] == "speech" and "audio_file" in item:
                silence_ms = int(item["pre_silence"] * 1000)
                if silence_ms > 0:
                    final_audio += AudioSegment.silent(duration=silence_ms)
                final_audio += AudioSegment.from_wav(item["audio_file"])

        out_path = os.path.join(OUTPUT_DIR, f"{job_id}_output.wav")
        final_audio.export(out_path, format="wav")
        jobs[job_id]["result"] = out_path

        update_job(job_id, 5, "done", "Final audio ready!")

    except Exception as e:
        import traceback
        jobs[job_id]["error"] = str(e)
        jobs.setdefault(job_id, {})["error"] = f"{e}\n{traceback.format_exc()}"


# ── Routes ──────────────────────────────────────────────────────────────────

@app.route("/")
def index():
    return render_template("index.html")

@app.route("/process", methods=["POST"])
def process():
    if "audio" not in request.files:
        return jsonify({"error": "No audio file provided"}), 400

    audio_file = request.files["audio"]
    job_id = str(uuid.uuid4())[:8]

    # Save uploaded audio
    in_path = os.path.join(UPLOAD_DIR, f"{job_id}_input.wav")
    audio_file.save(in_path)

    # Convert to WAV (browser sends webm/ogg)
    wav_path = os.path.join(UPLOAD_DIR, f"{job_id}_converted.wav")
    try:
        ffmpeg_path = "ffmpeg"
        subprocess.run(
            [ffmpeg_path, "-y", "-i", in_path, "-ar", "44100", "-ac", "1", wav_path],
            check=True, capture_output=True
        )
    except Exception as e:
        return jsonify({"error": f"Audio conversion failed: {e}"}), 500

    jobs[job_id] = {"steps": [], "result": None, "error": None}
    update_job(job_id, 1, "pending", "Audio received.")

    # Run pipeline in background thread
    t = threading.Thread(target=run_pipeline, args=(job_id, wav_path), daemon=True)
    t.start()

    return jsonify({"job_id": job_id})

@app.route("/status/<job_id>")
def status(job_id):
    job = jobs.get(job_id)
    if not job:
        return jsonify({"error": "Job not found"}), 404
    return jsonify({
        "steps": job["steps"],
        "result": job["result"] is not None,
        "error": job.get("error"),
    })

@app.route("/download/<job_id>")
def download(job_id):
    job = jobs.get(job_id)
    if not job or not job.get("result"):
        return jsonify({"error": "Result not ready"}), 404
    return send_file(job["result"], as_attachment=True,
                     download_name="translated_output.wav", mimetype="audio/wav")

@app.route("/result_url/<job_id>")
def result_url(job_id):
    job = jobs.get(job_id)
    if not job or not job.get("result"):
        return jsonify({"error": "Result not ready"}), 404
    return send_file(job["result"], mimetype="audio/wav")

if __name__ == "__main__":
    print("🚀 Audio Pipeline Web Server starting...")
    print("📡 Open http://localhost:5000 in your browser")
    app.run(debug=False, host="0.0.0.0", port=5000)
