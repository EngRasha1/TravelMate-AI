/* =========================================================
   TravelMate AI — Frontend Logic
   Talks ONLY to the existing FastAPI backend at BASE_URL.
   No API keys live here. No backend files are touched.
   ========================================================= */

// ---------------------------------------------------------
// CONFIG
// ---------------------------------------------------------
const BASE_URL = "http://127.0.0.1:8001";
const CHAT_ENDPOINT = `${BASE_URL}/chat`;

/*
  ⚠️ READ ME — REQUEST SHAPE
  ---------------------------------------------------------
  I was not able to inspect your app/main.py, so I don't know
  the exact field name your ChatRequest model expects.
  I default to the most common FastAPI convention: {"message": "..."}

  If your ChatRequest looks different, e.g.:
      class ChatRequest(BaseModel):
          user_input: str
          session_id: str | None = None

  ...then just edit the buildRequestBody() function below —
  it's the ONLY place the outgoing JSON shape is built.
*/
function buildRequestBody(userText) {
  return {
    message: userText
    // If your backend expects a different key, change "message" above,
    // e.g. { user_input: userText } or { prompt: userText }
  };
}

/*
  ⚠️ READ ME — RESPONSE SHAPE
  ---------------------------------------------------------
  Likewise, I don't know your exact response schema.
  extractReplyText() below tries several common field names
  (response, reply, message, answer, text, output) before
  giving up. If your backend returns something more nested
  (e.g. {"data": {"reply": "..."}}), just adjust this function.
*/
function extractReplyText(data) {
  if (typeof data === "string") return data;
  if (!data || typeof data !== "object") return null;

  const directKeys = ["response", "reply", "message", "answer", "text", "output", "result"];
  for (const key of directKeys) {
    if (typeof data[key] === "string" && data[key].trim().length > 0) {
      return data[key];
    }
  }
  // one level of nesting, just in case (e.g. data.data.response)
  if (data.data && typeof data.data === "object") {
    for (const key of directKeys) {
      if (typeof data.data[key] === "string" && data.data[key].trim().length > 0) {
        return data.data[key];
      }
    }
  }
  return null;
}

// ---------------------------------------------------------
// STATE
// ---------------------------------------------------------
let selectedStyles = new Set();
let currentTripDraft = null;

// ---------------------------------------------------------
// UTILITIES
// ---------------------------------------------------------
function $(sel) { return document.querySelector(sel); }
function $all(sel) { return document.querySelectorAll(sel); }

function showToast(message, duration = 4000) {
  const toast = $("#toast");
  toast.textContent = message;
  toast.hidden = false;
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => { toast.hidden = true; }, duration);
}

function escapeHtml(str) {
  const div = document.createElement("div");
  div.textContent = str;
  return div.innerHTML;
}

// ---------------------------------------------------------
// NAVIGATION (view switching, works for header + sidebar + mobile nav)
// ---------------------------------------------------------
function switchView(viewName) {
  $all(".view").forEach(v => v.classList.remove("active"));
  const target = $(`#view-${viewName}`);
  if (target) target.classList.add("active");

  $all(".nav-link").forEach(btn => {
    btn.classList.toggle("active", btn.dataset.view === viewName);
  });

  $("#mobileNav").classList.remove("open");
  window.scrollTo({ top: 0, behavior: "smooth" });

  if (viewName === "mytrips") renderTripsList("myTripsList", "myTripsEmpty", getAllTrips());
  if (viewName === "saved") renderTripsList("savedTripsList", "savedTripsEmpty", getSavedTrips());
}

document.addEventListener("click", (e) => {
  const navBtn = e.target.closest("[data-view]");
  if (navBtn) {
    switchView(navBtn.dataset.view);
  }
});

$("#mobileMenuBtn").addEventListener("click", () => {
  $("#mobileNav").classList.toggle("open");
});

// "New Trip" quick action
$('[data-action="new-trip"]').addEventListener("click", () => {
  switchView("planner");
  $("#plannerForm").reset();
  selectedStyles.clear();
  $all(".chip.selected").forEach(c => c.classList.remove("selected"));
  $("#tripResult").hidden = true;
});

$('[data-action="settings"]').addEventListener("click", () => {
  showToast("Settings panel isn't built yet — nothing to configure right now.");
});

// ---------------------------------------------------------
// TRIP PLANNER FORM
// ---------------------------------------------------------
$("#styleChips").addEventListener("click", (e) => {
  const chip = e.target.closest(".chip");
  if (!chip) return;
  const style = chip.dataset.style;
  if (selectedStyles.has(style)) {
    selectedStyles.delete(style);
    chip.classList.remove("selected");
  } else {
    selectedStyles.add(style);
    chip.classList.add("selected");
  }
});

$("#plannerForm").addEventListener("submit", async (e) => {
  e.preventDefault();

  const destination = $("#destination").value.trim();
  if (!destination) {
    showToast("Please enter a destination first.");
    return;
  }

  const tripInfo = {
    destination,
    startDate: $("#startDate").value,
    endDate: $("#endDate").value,
    travelers: $("#travelers").value,
    budget: $("#budget").value,
    styles: Array.from(selectedStyles),
    preferences: $("#preferences").value.trim()
  };

  // Turn the structured form into one natural-language prompt for the chat model.
  const promptParts = [
    `Plan a trip to ${tripInfo.destination}.`,
    tripInfo.startDate && tripInfo.endDate
      ? `Dates: ${tripInfo.startDate} to ${tripInfo.endDate}.`
      : "",
    `Travelers: ${tripInfo.travelers}.`,
    `Budget: ${tripInfo.budget}.`,
    tripInfo.styles.length ? `Travel style: ${tripInfo.styles.join(", ")}.` : "",
    tripInfo.preferences ? `Additional preferences: ${tripInfo.preferences}` : ""
  ].filter(Boolean).join(" ");

  const btn = $("#generateTripBtn");
  btn.disabled = true;
  btn.textContent = "TravelMate is planning your trip...";

  const resultEl = $("#tripResult");
  resultEl.hidden = false;
  resultEl.innerHTML = `
    <div class="ai-response-card">
      <div class="msg-loading" style="background:none;padding:0;">
        <span class="dot"></span><span class="dot"></span><span class="dot"></span>
        &nbsp;Building your itinerary...
      </div>
    </div>`;

  try {
    const aiText = await sendToBackend(promptParts);
    renderTripResult(tripInfo, aiText);
    currentTripDraft = { tripInfo, aiText, createdAt: Date.now() };
    saveTripToHistory(currentTripDraft);
  } catch (err) {
    resultEl.innerHTML = `
      <div class="ai-response-card msg-error">
        Sorry, I couldn't connect to TravelMate right now. Please try again.
      </div>`;
  } finally {
    btn.disabled = false;
    btn.textContent = "✨ Generate My Trip";
  }
});

function renderTripResult(tripInfo, aiText) {
  const resultEl = $("#tripResult");
  resultEl.innerHTML = `
    <div class="trip-overview">
      <h3>Trip Overview</h3>
      <div class="trip-overview-grid">
        <div class="overview-item"><strong>${escapeHtml(tripInfo.destination)}</strong>Destination</div>
        <div class="overview-item"><strong>${tripInfo.startDate || "—"} → ${tripInfo.endDate || "—"}</strong>Dates</div>
        <div class="overview-item"><strong>${tripInfo.travelers}</strong>Travelers</div>
        <div class="overview-item"><strong>${tripInfo.budget}</strong>Budget</div>
        <div class="overview-item"><strong>${tripInfo.styles.join(", ") || "—"}</strong>Style</div>
      </div>
    </div>
    <div class="ai-response-card">${escapeHtml(aiText)}</div>
    <button class="btn btn-secondary save-trip-btn" id="saveTripBtn">❤️ Save this itinerary</button>
  `;

  $("#saveTripBtn").addEventListener("click", () => {
    if (currentTripDraft) {
      saveTripToSaved(currentTripDraft);
      showToast("Trip saved to your Saved Trips.");
    }
  });
}

// ---------------------------------------------------------
// CHAT
// ---------------------------------------------------------
const chatMessages = $("#chatMessages");

function appendMessage(role, text) {
  const emptyState = $("#chatEmptyState");
  if (emptyState) emptyState.remove();

  const div = document.createElement("div");
  div.className = `msg ${role === "user" ? "msg-user" : role === "error" ? "msg-error" : "msg-ai"}`;
  div.textContent = text;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
  return div;
}

function appendLoadingBubble() {
  const emptyState = $("#chatEmptyState");
  if (emptyState) emptyState.remove();

  const div = document.createElement("div");
  div.className = "msg-loading";
  div.id = "loadingBubble";
  div.innerHTML = `<span class="dot"></span><span class="dot"></span><span class="dot"></span>`;
  chatMessages.appendChild(div);
  chatMessages.scrollTop = chatMessages.scrollHeight;
}

function removeLoadingBubble() {
  const el = $("#loadingBubble");
  if (el) el.remove();
}

async function sendToBackend(userText) {
  const body = buildRequestBody(userText);

  const res = await fetch(CHAT_ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body)
  });

  if (!res.ok) {
    throw new Error(`Server responded with status ${res.status}`);
  }

  const data = await res.json();
  const replyText = extractReplyText(data);

  if (replyText === null) {
    // We got a response but couldn't find a recognizable text field.
    // Surface the raw JSON so it's still useful, and so the developer
    // can see what shape to add to extractReplyText().
    console.warn("TravelMate AI: unrecognized /chat response shape:", data);
    return typeof data === "object" ? JSON.stringify(data, null, 2) : String(data);
  }
  return replyText;
}

async function handleChatSubmit(userText) {
  if (!userText.trim()) return;

  appendMessage("user", userText);
  $("#chatInput").value = "";
  $("#sendBtn").disabled = true;
  appendLoadingBubble();

  try {
    const reply = await sendToBackend(userText);
    removeLoadingBubble();
    appendMessage("ai", reply);
  } catch (err) {
    removeLoadingBubble();
    appendMessage("error", "Sorry, I couldn't connect to TravelMate right now. Please try again.");
    showToast("Backend unavailable. Is uvicorn running on port 8000?");
  } finally {
    $("#sendBtn").disabled = false;
    $("#chatInput").focus();
  }
}

$("#chatForm").addEventListener("submit", (e) => {
  e.preventDefault();
  const text = $("#chatInput").value;
  handleChatSubmit(text);
});

$("#quickSuggestions").addEventListener("click", (e) => {
  const chip = e.target.closest(".suggestion-chip");
  if (!chip) return;
  handleChatSubmit(chip.textContent);
});

// ---------------------------------------------------------
// LOCAL STORAGE — TRIPS
// ---------------------------------------------------------
const HISTORY_KEY = "travelmate_trip_history";
const SAVED_KEY = "travelmate_saved_trips";

function getAllTrips() {
  try { return JSON.parse(localStorage.getItem(HISTORY_KEY)) || []; }
  catch { return []; }
}
function getSavedTrips() {
  try { return JSON.parse(localStorage.getItem(SAVED_KEY)) || []; }
  catch { return []; }
}
function saveTripToHistory(trip) {
  const trips = getAllTrips();
  trips.unshift(trip);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(trips.slice(0, 20)));
}
function saveTripToSaved(trip) {
  const trips = getSavedTrips();
  trips.unshift(trip);
  localStorage.setItem(SAVED_KEY, JSON.stringify(trips.slice(0, 20)));
}

function renderTripsList(listId, emptyId, trips) {
  const listEl = $(`#${listId}`);
  const emptyEl = $(`#${emptyId}`);

  if (!trips || trips.length === 0) {
    listEl.innerHTML = "";
    emptyEl.style.display = "block";
    return;
  }
  emptyEl.style.display = "none";
  listEl.innerHTML = trips.map(trip => `
    <div class="trip-card">
      <h4>${escapeHtml(trip.tripInfo.destination)}</h4>
      <div class="trip-meta">
        ${trip.tripInfo.startDate || "—"} → ${trip.tripInfo.endDate || "—"} ·
        ${escapeHtml(trip.tripInfo.budget)} · ${escapeHtml(trip.tripInfo.travelers)} traveler(s)
      </div>
    </div>
  `).join("");
}

// ---------------------------------------------------------
// INIT
// ---------------------------------------------------------
switchView("home");