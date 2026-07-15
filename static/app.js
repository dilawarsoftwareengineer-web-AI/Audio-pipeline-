/* ═══════════════════════════════════════════════
   VoiceBridge — Frontend Logic (Vanilla JS)
   ═══════════════════════════════════════════════ */

let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let recordingTimer = null;
let elapsedSeconds = 0;
let pollInterval = null;

// Web Audio API for visualizer
let audioContext = null;
let analyser = null;
let dataArray = null;
let animationFrameId = null;

const recordBtn = document.getElementById("record-btn");
const btnLabel = document.getElementById("btn-label");
const recDot = document.getElementById("rec-dot");
const timerEl = document.getElementById("timer");
const visualizerCanvas = document.getElementById("visualizer");
const visualizerWrap = document.getElementById("visualizer-wrap");
const idleIcon = document.getElementById("idle-icon");
const errorBox = document.getElementById("error-box");
const errorText = document.getElementById("error-text");

const transcriptText = document.getElementById("transcript-text");
const translationText = document.getElementById("translation-text");
const audioSection = document.getElementById("audio-section");
const audioPlayer = document.getElementById("audio-player");
const downloadBtn = document.getElementById("download-btn");

// Reset UI state
function resetUI() {
  errorBox.style.display = "none";
  audioSection.style.display = "none";
  transcriptText.innerText = "Your transcription will appear here...";
  transcriptText.classList.remove("active");
  translationText.innerText = "اردو ترجمہ یہاں ظاہر ہوگا...";
  translationText.classList.remove("active");

  // Reset steps
  for (let i = 1; i <= 5; i++) {
    const stepEl = document.getElementById(`step-${i}`);
    if (stepEl) {
      stepEl.className = "step";
      const statusEl = stepEl.querySelector(".step-status");
      if (statusEl) {
        statusEl.className = "step-status idle";
        statusEl.innerText = "●";
      }
    }
  }
}

// Format time
function formatTime(sec) {
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

// Start visualizer animation
function startVisualizer(stream) {
  audioContext = new (window.AudioContext || window.webkitAudioContext)();
  const source = audioContext.createMediaStreamSource(stream);
  analyser = audioContext.createAnalyser();
  analyser.fftSize = 256;
  source.connect(analyser);

  const bufferLength = analyser.frequencyBinCount;
  dataArray = new Uint8Array(bufferLength);

  visualizerCanvas.style.display = "block";
  idleIcon.style.display = "none";

  const canvasCtx = visualizerCanvas.getContext("2d");
  const width = visualizerCanvas.width;
  const height = visualizerCanvas.height;

  function draw() {
    animationFrameId = requestAnimationFrame(draw);
    analyser.getByteFrequencyData(dataArray);

    canvasCtx.fillStyle = "rgba(6, 11, 20, 0.4)";
    canvasCtx.fillRect(0, 0, width, height);

    const barWidth = (width / bufferLength) * 1.5;
    let barHeight;
    let x = 0;

    for (let i = 0; i < bufferLength; i++) {
      barHeight = dataArray[i] / 2.5;

      // Beautiful gradient color
      const percent = i / bufferLength;
      const r = Math.floor(124 + percent * 100);
      const g = Math.floor(58 + percent * 100);
      const b = 237;
      canvasCtx.fillStyle = `rgb(${r}, ${g}, ${b})`;

      // Center visualizer vertically
      canvasCtx.fillRect(x, height / 2 - barHeight / 2, barWidth - 1, barHeight);
      x += barWidth;
    }
  }
  draw();
}

// Stop visualizer animation
function stopVisualizer() {
  if (animationFrameId) {
    cancelAnimationFrame(animationFrameId);
  }
  if (audioContext) {
    audioContext.close();
  }
  visualizerCanvas.style.display = "none";
  idleIcon.style.display = "block";
}

// Toggle recording state
async function toggleRecording() {
  if (isRecording) {
    stopRecording();
  } else {
    await startRecording();
  }
}

// Start mic recording
async function startRecording() {
  resetUI();
  audioChunks = [];

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    
    // Choose codec
    let mimeType = "audio/webm";
    if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
      mimeType = "audio/webm;codecs=opus";
    } else if (MediaRecorder.isTypeSupported("audio/ogg;codecs=opus")) {
      mimeType = "audio/ogg;codecs=opus";
    }

    mediaRecorder = new MediaRecorder(stream, { mimeType });
    mediaRecorder.ondataavailable = (event) => {
      if (event.data.size > 0) {
        audioChunks.push(event.data);
      }
    };

    mediaRecorder.onstop = () => {
      const audioBlob = new Blob(audioChunks, { type: mimeType });
      uploadAudio(audioBlob);
    };

    // UI state
    isRecording = true;
    recordBtn.classList.add("recording");
    btnLabel.innerText = "Stop Recording";
    
    // Start visualizer and timer
    startVisualizer(stream);
    elapsedSeconds = 0;
    timerEl.innerText = "00:00";
    recordingTimer = setInterval(() => {
      elapsedSeconds++;
      timerEl.innerText = formatTime(elapsedSeconds);
    }, 1000);

    mediaRecorder.start(100);
  } catch (err) {
    showError("Microphone permission denied or not available: " + err.message);
  }
}

// Stop mic recording
function stopRecording() {
  if (!isRecording) return;
  
  isRecording = false;
  recordBtn.classList.remove("recording");
  btnLabel.innerText = "Processing...";
  recordBtn.disabled = true;

  clearInterval(recordingTimer);
  stopVisualizer();

  if (mediaRecorder) {
    mediaRecorder.stop();
    // Stop all media tracks to release microphone
    mediaRecorder.stream.getTracks().forEach((track) => track.stop());
  }
}

// Handle file upload selection
function handleFileUpload(event) {
  const file = event.target.files[0];
  if (!file) return;

  resetUI();
  recordBtn.disabled = true;
  btnLabel.innerText = "Processing file...";
  
  uploadAudio(file);
}

// Send audio to Flask server
async function uploadAudio(fileOrBlob) {
  const formData = new FormData();
  formData.append("audio", fileOrBlob, "input_audio.wav");

  try {
    // Mark first step (input) as running
    updateStepUI(1, "running", "Uploading audio...");

    const response = await fetch("/process", {
      method: "POST",
      body: formData,
    });

    if (!response.ok) {
      throw new Error(`Server returned status ${response.status}`);
    }

    const result = await response.json();
    if (result.error) {
      throw new Error(result.error);
    }

    updateStepUI(1, "done", "Audio uploaded successfully.");
    pollJobStatus(result.job_id);
  } catch (err) {
    showError(err.message);
    updateStepUI(1, "error", "Failed to process audio input.");
    finalizeProcessingState();
  }
}

// Poll job status
function pollJobStatus(jobId) {
  if (pollInterval) clearInterval(pollInterval);

  pollInterval = setInterval(async () => {
    try {
      const response = await fetch(`/status/${jobId}`);
      if (!response.ok) throw new Error("Could not fetch status.");

      const data = await response.json();
      
      // Update step visual states
      if (data.steps) {
        data.steps.forEach((stepInfo) => {
          updateStepUI(stepInfo.step, stepInfo.status, stepInfo.detail);
          
          // Populate transcription or translation if available
          if (stepInfo.step === 2 && stepInfo.data && stepInfo.data.transcript) {
            transcriptText.innerText = stepInfo.data.transcript;
            transcriptText.classList.add("active");
          }
          if (stepInfo.step === 3 && stepInfo.data && stepInfo.data.translation) {
            translationText.innerText = stepInfo.data.translation;
            translationText.classList.add("active");
          }
        });
      }

      if (data.error) {
        showError(data.error);
        clearInterval(pollInterval);
        finalizeProcessingState();
        return;
      }

      if (data.result) {
        // Ready!
        clearInterval(pollInterval);
        
        // Show audio player
        audioPlayer.src = `/result_url/${jobId}`;
        downloadBtn.href = `/download/${jobId}`;
        audioSection.style.display = "flex";
        
        finalizeProcessingState();
      }
    } catch (err) {
      showError("Status polling error: " + err.message);
      clearInterval(pollInterval);
      finalizeProcessingState();
    }
  }, 1200);
}

// Helper to update specific step UI
function updateStepUI(stepNumber, status, detail) {
  const stepEl = document.getElementById(`step-${stepNumber}`);
  if (!stepEl) return;

  // Add status class
  stepEl.className = `step ${status}`;
  
  // Update detail description
  const detailEl = stepEl.querySelector(".step-detail");
  if (detailEl && detail) {
    detailEl.innerText = detail;
  }

  // Update status icon
  const statusEl = stepEl.querySelector(".step-status");
  if (statusEl) {
    statusEl.className = `step-status ${status}`;
    if (status === "running") {
      statusEl.innerText = "⏳";
    } else if (status === "done") {
      statusEl.innerText = "✓";
    } else if (status === "error") {
      statusEl.innerText = "✗";
    } else {
      statusEl.innerText = "●";
    }
  }
}

// Reset button state after processing
function finalizeProcessingState() {
  recordBtn.disabled = false;
  recordBtn.classList.remove("recording");
  btnLabel.innerText = "Start Recording";
}

// Show error messages
function showError(msg) {
  errorText.innerText = msg;
  errorBox.style.display = "flex";
}
