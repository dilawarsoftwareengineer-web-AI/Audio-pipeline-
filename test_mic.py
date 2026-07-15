import sounddevice as sd
import numpy as np
import scipy.io.wavfile as wav
import winsound, time

MIC_DEVICES = {
    1:  "Microphone Array (Realtek Audio)",
    5:  "Microphone Array (Realtek Audio) - Alt",
    11: "Microphone Array (Realtek HD Audio Mic Array)",
    12: "Jack Mic (Realtek HD Audio Front Mic)",
}

FS = 44100
DURATION = 4  # seconds

print("=" * 55)
print(" MIC DEVICE TESTER")
print("=" * 55)
print("Each device will record 4 seconds.")
print("Speak during each recording to find the best device.\n")

results = []

for device_id, device_name in MIC_DEVICES.items():
    try:
        print(f"\nTesting device [{device_id}]: {device_name}")
        print("  Beep = start speaking NOW...")
        winsound.Beep(1000, 400)
        recording = sd.rec(int(DURATION * FS), samplerate=FS, channels=1, device=device_id)
        sd.wait()
        amp = float(np.max(np.abs(recording)))
        filename = f"test_device_{device_id}.wav"
        wav.write(filename, FS, (recording * 32767).astype(np.int16))
        print(f"  Max Amplitude: {amp:.4f}  -> saved to {filename}")
        results.append((device_id, device_name, amp, filename))
    except Exception as e:
        print(f"  ERROR: {e}")
        results.append((device_id, device_name, 0, None))

print("\n" + "=" * 55)
print(" RESULTS (sorted by amplitude):")
print("=" * 55)
results.sort(key=lambda x: x[2], reverse=True)
for rank, (did, dname, amp, fn) in enumerate(results):
    marker = " <-- BEST MIC" if rank == 0 else ""
    print(f"  [{did}] {dname[:40]:<40} amp={amp:.4f}{marker}")

best = results[0]
print(f"\nRecommended device ID: {best[0]}")
print(f"Add this to pipeline.py: sd.default.device = {best[0]}")
