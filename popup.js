const JOB_KEY = "hiddenLinkedInJobs";
const POSTER_KEY = "hiddenLinkedInPosters";
const APPLIED_KEY = "appliedLinkedInJobs";
const DEBUG_KEY = "debugMode";

const jobCountEl = document.getElementById("job-count");
const posterCountEl = document.getElementById("poster-count");
const appliedCountEl = document.getElementById("applied-count");
const statusEl = document.getElementById("status");
const exportBtn = document.getElementById("export-btn");
const importBtn = document.getElementById("import-btn");
const fileInput = document.getElementById("file-input");
const debugToggle = document.getElementById("debug-toggle");

function showStatus(msg, isError) {
  statusEl.textContent = msg;
  statusEl.className = "status" + (isError ? " error" : "");
  if (!isError) setTimeout(() => { statusEl.textContent = ""; }, 3000);
}

// Load counts on open
chrome.storage.local.get([JOB_KEY, POSTER_KEY, APPLIED_KEY], (data) => {
  const jobs = data[JOB_KEY] || {};
  const posters = data[POSTER_KEY] || {};
  const applied = data[APPLIED_KEY] || {};
  jobCountEl.textContent = Object.keys(jobs).length;
  posterCountEl.textContent = Object.keys(posters).length;
  appliedCountEl.textContent = Object.keys(applied).length;
});

// Export
exportBtn.addEventListener("click", () => {
  chrome.storage.local.get([JOB_KEY, POSTER_KEY, APPLIED_KEY], (data) => {
    const backup = {
      exportedAt: new Date().toISOString(),
      hiddenJobs: data[JOB_KEY] || {},
      hiddenPosters: data[POSTER_KEY] || {},
      appliedJobs: data[APPLIED_KEY] || {}
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const date = new Date().toISOString().slice(0, 10);
    a.download = `linkedin-hidden-backup-${date}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showStatus("Backup exported!");
  });
});

// Import
importBtn.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (ev) => {
    try {
      const data = JSON.parse(ev.target.result);
      if (!data.hiddenJobs && !data.hiddenPosters && !data.appliedJobs) {
        showStatus("Invalid backup file", true);
        return;
      }
      const jobs = data.hiddenJobs || {};
      const posters = data.hiddenPosters || {};
      const applied = data.appliedJobs || {};
      const updates = {};
      if (Object.keys(jobs).length) updates[JOB_KEY] = jobs;
      if (Object.keys(posters).length) updates[POSTER_KEY] = posters;
      if (Object.keys(applied).length) updates[APPLIED_KEY] = applied;
      chrome.storage.local.set(updates, () => {
        jobCountEl.textContent = Object.keys(jobs).length;
        posterCountEl.textContent = Object.keys(posters).length;
        appliedCountEl.textContent = Object.keys(applied).length;
        const parts = [`${Object.keys(jobs).length} jobs`, `${Object.keys(posters).length} posters`];
        if (Object.keys(applied).length) parts.push(`${Object.keys(applied).length} applied`);
        showStatus(`Imported ${parts.join(", ")}`);
      });
    } catch {
      showStatus("Failed to parse backup file", true);
    }
  };
  reader.readAsText(file);
  fileInput.value = "";
});

// Debug toggle
chrome.storage.local.get([DEBUG_KEY], (data) => {
  debugToggle.checked = !!data[DEBUG_KEY];
});

debugToggle.addEventListener("change", () => {
  chrome.storage.local.set({ [DEBUG_KEY]: debugToggle.checked });
});
