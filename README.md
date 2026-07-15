# Audio Pipeline with Whisper and Piper TTS

An automated audio processing pipeline that captures voice, transcribes it, translates it, and speaks it back in Urdu using high-quality TTS.

## Workflow
1.  **Mic Input**: Records audio (auto-detects silence or fixed duration).
2.  **Transcribe**: Uses `faster-whisper` (Whisper model) with VAD and word-level timestamping for accurate pause detection.
3.  **Translate**: Translates text to Urdu using Google Translate.
4.  **TTS**: Generates speech using `gTTS` (offline playback support).
5.  **Assemble**: Reconstructs the audio, preserving the original conversational pauses.

## Prerequisites
-   Python 3.10+
-   **FFmpeg**: Must be installed and added to your system PATH. [Download FFmpeg](https://ffmpeg.org/download.html)

## Installation

1.  Clone the repository:
    ```bash
    git clone https://github.com/JawadAliAI/Audio-pipeline-with-Whisper-and-Piper-TTS.git
    cd Audio-pipeline-with-Whisper-and-Piper-TTS
    ```

2.  Install Python dependencies:
    ```bash
    pip install -r requirements.txt
    ```

3.  Run the setup script to download Piper TTS and Voice Models:
    ```bash
    python setup.py
    ```

## Usage

Run the main pipeline:
```bash
python pipeline.py
```

-   The script will record 10 seconds of audio to `input_audio.wav`.
-   It will process the audio and generate `final_output.wav`.
-   If you want to re-record, simply delete `input_audio.wav` or let the script run (it reuses the file if present, unless modified).

## configuration
Edit `pipeline.py` to change:
-   `MODEL_SIZE`: Whisper model size (default `small`).
-   `TARGET_LANG`: Target language for translation/TTS (default `hi`).
-   Recording duration.
