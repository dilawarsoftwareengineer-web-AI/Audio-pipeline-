import os
import requests
import zipfile
import io

# URLs for Piper and Voice Model
PIPER_URL = "https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip"

# Hindi Model (works for Urdu via mutual intelligibility)
VOICE_ONNX = "https://huggingface.co/rhasspy/piper-voices/resolve/main/hi/hi_IN/pratham/medium/hi_IN-pratham-medium.onnx"
VOICE_JSON = "https://huggingface.co/rhasspy/piper-voices/resolve/main/hi/hi_IN/pratham/medium/hi_IN-pratham-medium.onnx.json"

DEST_DIR = "piper"
VOICE_DIR = "piper_voices"

def download_and_extract(url, extract_to):
    print(f"Downloading Piper from {url}...")
    try:
        r = requests.get(url)
        r.raise_for_status()
        z = zipfile.ZipFile(io.BytesIO(r.content))
        z.extractall(extract_to)
        print("Piper Extracted successfully.")
    except Exception as e:
        print(f"Failed to download/extract Piper: {e}")

def download_file(url, folder):
    if not os.path.exists(folder):
        os.makedirs(folder)
    local_filename = os.path.join(folder, url.split('/')[-1])
    if os.path.exists(local_filename):
        print(f"File {local_filename} already exists. Skipping.")
        return local_filename
        
    print(f"Downloading {url} to {local_filename}...")
    try:
        with requests.get(url, stream=True) as r:
            r.raise_for_status()
            with open(local_filename, 'wb') as f:
                for chunk in r.iter_content(chunk_size=8192):
                    f.write(chunk)
        print("Downloaded.")
    except Exception as e:
        print(f"Failed to download {url}: {e}")
    return local_filename

if __name__ == "__main__":
    if not os.path.exists(os.path.join(DEST_DIR, "piper.exe")):
        print("Installing Piper...")
        # Piper zip extracts to a 'piper' folder usually, so we extract to current dir
        download_and_extract(PIPER_URL, ".")
    else:
        print("Piper executable found.")

    print("Downloading Voice Models...")
    download_file(VOICE_ONNX, VOICE_DIR)
    download_file(VOICE_JSON, VOICE_DIR)
    
    print("\nSetup Complete! You can now run pipeline.py")
