import os
import sys
import time
import json
import numpy as np
import sounddevice as sd
import scipy.io.wavfile as wav
import subprocess
from faster_whisper import WhisperModel
from pydub import AudioSegment
from deep_translator import GoogleTranslator
from colorama import init, Fore, Style
from gtts import gTTS

# Force UTF-8 output so Hindi/Urdu characters print correctly on Windows
sys.stdout.reconfigure(encoding='utf-8', errors='replace')
sys.stderr.reconfigure(encoding='utf-8', errors='replace')

init(autoreset=True)

# Configuration
INPUT_FILE = "input_audio.wav"
OUTPUT_FILE = "final_output.wav"
MODEL_SIZE = "small"
TARGET_LANG = "ur"   # Urdu — supported natively by gTTS
INPUT_DEVICE = 1     # Device [1]: Microphone Array (Realtek Audio) - confirmed working

def record_audio(filename, duration=None, fs=44100):
    print(f"{Fore.CYAN}Step 1: Recording Audio... {Style.RESET_ALL}")
    
    if not duration:
        duration = 15

    # Countdown so user knows when to start speaking
    print(f"{Fore.YELLOW}Get ready to speak! Recording starts in:{Style.RESET_ALL}")
    for i in range(3, 0, -1):
        print(f"{Fore.YELLOW}  {i}...{Style.RESET_ALL}")
        import winsound
        winsound.Beep(880 if i > 1 else 1200, 300)
        time.sleep(1)
    print(f"{Fore.GREEN}>>> RECORDING NOW for {duration} seconds — SPEAK! <<<{Style.RESET_ALL}")
    
    recording = sd.rec(int(duration * fs), samplerate=fs, channels=1, device=INPUT_DEVICE)
    sd.wait()
    print(f"{Fore.YELLOW}Recording complete.{Style.RESET_ALL}")
    
    max_amp = np.max(np.abs(recording))
    print(f"Max Amplitude: {max_amp:.4f} (Silence < 0.01)")
    if max_amp < 0.01:
        print(f"{Fore.RED}WARNING: Audio seems silent! Check your microphone settings.{Style.RESET_ALL}")
        
    wav.write(filename, fs, (recording * 32767).astype(np.int16))
    print(f"{Fore.GREEN}Audio saved to {filename}{Style.RESET_ALL}")

def transcribe_audio(filename):
    print(f"\n{Fore.CYAN}Step 2 & 3: Whisper Transcribe & Pause Detection (Word-Level)...{Style.RESET_ALL}")
    model = WhisperModel(MODEL_SIZE, device="cpu", compute_type="int8")
    
    print("Transcribing...")
    segments_generator, info = model.transcribe(
        filename,
        beam_size=5,
        word_timestamps=True,
        vad_filter=False,  # Disabled: VAD was incorrectly rejecting valid speech
    )
    print(f"Detected language: '{info.language}' (probability: {info.language_probability:.2f})")
    
    segments = list(segments_generator)
    print(f"Found {len(segments)} segments.")
    
    structured_data = []
    
    current_segment_words = []
    current_segment_start = 0.0
    previous_word_end = 0.0
    
    # Flatten all words from all whisper segments
    all_words = []
    for segment in segments:
        if segment.words:
            all_words.extend(segment.words)
            
    if not all_words:
        return []

    # Initialize with first word
    current_segment_start = all_words[0].start
    previous_word_end = 0.0 # Start of file
    
    first_word = True
    
    for word in all_words:
        start = word.start
        end = word.end
        text = word.word.strip()
        
        if first_word:
            # The gap before the very first word in the file
            gap = start
            first_word = False
        else:
            gap = start - previous_word_end
            
        # If the gap is substantial (e.g. > 0.6s), we split here
        if gap > 0.6 and current_segment_words:
            full_text = " ".join(current_segment_words)
            pass

        # Check if we should split
        # Split if gap > threshold using 0.6s
        if not first_word and gap > 0.6 and current_segment_words:
            # Finish the *previous* group
            full_text = " ".join(current_segment_words)
            group_end = previous_word_end
            
        
            last_end = structured_data[-1]['end'] if structured_data else 0.0
            pre_silence = current_segment_start - last_end
            if pre_silence < 0: pre_silence = 0
            
            print(f"[{current_segment_start:.2f}s -> {group_end:.2f}s] {full_text} (Pre-pause: {pre_silence:.2f}s)")
            
            structured_data.append({
                "type": "speech",
                "start": current_segment_start,
                "end": group_end,
                "duration": group_end - current_segment_start,
                "text": full_text,
                "pre_silence": pre_silence
            })
            
            # Start new group
            current_segment_words = []
            current_segment_start = start
            
        current_segment_words.append(text)
        previous_word_end = end

    # Append the final remaining segment
    if current_segment_words:
        full_text = " ".join(current_segment_words)
        last_end = structured_data[-1]['end'] if structured_data else 0.0
        pre_silence = current_segment_start - last_end
        if pre_silence < 0: pre_silence = 0
        
        print(f"[{current_segment_start:.2f}s -> {previous_word_end:.2f}s] {full_text} (Pre-pause: {pre_silence:.2f}s)")
        
        structured_data.append({
            "type": "speech",
            "start": current_segment_start,
            "end": previous_word_end,
            "duration": previous_word_end - current_segment_start,
            "text": full_text,
            "pre_silence": pre_silence
        })
        
    return structured_data

def translate_structure(data, target_lang):
    print(f"\n{Fore.CYAN}Step 4: Translating segments...{Style.RESET_ALL}")
    translator = GoogleTranslator(source='auto', target=target_lang)
    
    for item in data:
        if item['type'] == 'speech':
            original = item['text']
            translated = translator.translate(original)
            item['translated_text'] = translated
            print(f"Orig: {original} -> Trans: {translated}")
            
    return data

def generate_tts_for_segments(data, lang):
    print(f"\n{Fore.CYAN}Step 5: Generating TTS (gTTS — Urdu support)...{Style.RESET_ALL}")
    
    for i, item in enumerate(data):
        if item['type'] == 'speech':
            text = item.get('translated_text', '')
            if not text:
                print(f"{Fore.RED}Warning: No text to speak for segment {i}{Style.RESET_ALL}")
                continue

            mp3_filename = f"segment_{i}.mp3"
            output_filename = f"segment_{i}.wav"
            print(f"Generating TTS for segment {i}: '{text}'")
            
            try:
                tts = gTTS(text=text, lang="ur", slow=False)
                tts.save(mp3_filename)
                
                audio_seg = AudioSegment.from_mp3(mp3_filename)
                audio_seg.export(output_filename, format="wav")
                item['audio_file'] = output_filename
                
                # Cleanup the intermediate mp3
                if os.path.exists(mp3_filename):
                    os.remove(mp3_filename)
                print(f"Generated audio for segment {i}")
            except Exception as e:
                print(f"{Fore.RED}Error generating TTS for segment {i}: {e}{Style.RESET_ALL}")

def assemble_final_audio(data, original_audio_file, output_file):
    print(f"\n{Fore.CYAN}Step 6 & 7: Inserting Silence & Assembling...{Style.RESET_ALL}")
    
    final_audio = AudioSegment.empty()
    
    for item in data:
        if item['type'] == 'speech':
            if 'audio_file' not in item:
                print(f"{Fore.RED}Skipping segment - no audio file.{Style.RESET_ALL}")
                continue

            # Add silence
            silence_duration_ms = int(item['pre_silence'] * 1000)
            if silence_duration_ms > 0:
                final_audio += AudioSegment.silent(duration=silence_duration_ms)
            
            # Add TTS audio
            segment_audio = AudioSegment.from_wav(item['audio_file'])
            final_audio += segment_audio
            
            # os.remove(item['audio_file'])
            
    # Save
    final_audio.export(output_file, format="wav")
    print(f"\n{Fore.GREEN}Done! Final audio saved to: {output_file}{Style.RESET_ALL}")

def main():
    # 1. Capture
    if not os.path.exists(INPUT_FILE):
        record_audio(INPUT_FILE, duration=15)
    else:
        print(f"Using existing {INPUT_FILE}")

    # 2 & 3. Transcribe
    timeline = transcribe_audio(INPUT_FILE)
    
    if not timeline:
        print("No speech detected.")
        return

    # 4. Translate
    timeline = translate_structure(timeline, TARGET_LANG)
    
    # 5. TTS
    generate_tts_for_segments(timeline, TARGET_LANG)
    
    # 6 & 7. Assemble
    assemble_final_audio(timeline, INPUT_FILE, OUTPUT_FILE)

if __name__ == "__main__":
    main()
