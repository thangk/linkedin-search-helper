// LinkedIn Job Hider
// Hides job postings from search results so they don't keep showing up.
// Hidden jobs (with metadata) are stored in chrome.storage.local.

const STORAGE_KEY = "hiddenLinkedInJobs";
const POSTER_STORAGE_KEY = "hiddenLinkedInPosters";
const APPLIED_STORAGE_KEY = "appliedLinkedInJobs";
const FILTER_KEY = "filterSettings";

// { jobId: { title, company, location, metadata, postedAt, url, logo, hiddenAt } }
let hiddenJobs = {};
// { posterName: { hiddenAt } }
let hiddenPosters = {};
// { jobId: { title, company, location, metadata, postedAt, url, logo, appliedAt } }
let appliedJobs = {};
let debugMode = false;
// { countries: string[], time: null | "week" | "month" }
let filterSettings = { countries: [], time: null };
// Tracks detail page elements for state management
let detailPageState = null;

function loadHiddenJobs() {
  return new Promise((resolve) => {
    chrome.storage.local.get([STORAGE_KEY], (data) => {
      const stored = data[STORAGE_KEY];
      if (Array.isArray(stored)) {
        hiddenJobs = {};
        for (const id of stored) {
          hiddenJobs[id] = { title: "Unknown", company: "Unknown", url: "", hiddenAt: null };
        }
        saveHiddenJobs();
      } else {
        hiddenJobs = stored || {};
      }
      resolve();
    });
  });
}

function loadHiddenPosters() {
  return new Promise((resolve) => {
    chrome.storage.local.get([POSTER_STORAGE_KEY], (data) => {
      hiddenPosters = data[POSTER_STORAGE_KEY] || {};
      resolve();
    });
  });
}

function loadDebugMode() {
  return new Promise((resolve) => {
    chrome.storage.local.get(["debugMode"], (data) => {
      debugMode = !!data.debugMode;
      resolve();
    });
  });
}

function loadAppliedJobs() {
  return new Promise((resolve) => {
    chrome.storage.local.get([APPLIED_STORAGE_KEY], (data) => {
      appliedJobs = data[APPLIED_STORAGE_KEY] || {};
      resolve();
    });
  });
}

function saveAppliedJobs() {
  if (!isContextValid()) return;
  chrome.storage.local.set({ [APPLIED_STORAGE_KEY]: appliedJobs });
}

function loadFilterSettings() {
  return new Promise((resolve) => {
    chrome.storage.local.get([FILTER_KEY], (data) => {
      filterSettings = data[FILTER_KEY] || { countries: [], time: null };
      resolve();
    });
  });
}

function saveFilterSettings() {
  if (!isContextValid()) return;
  chrome.storage.local.set({ [FILTER_KEY]: filterSettings });
}

function saveHiddenPosters() {
  if (!isContextValid()) return;
  chrome.storage.local.set({ [POSTER_STORAGE_KEY]: hiddenPosters });
}

function isPosterHidden(companyName) {
  if (!companyName) return false;
  const lower = companyName.toLowerCase();
  return Object.keys(hiddenPosters).some(p => p.toLowerCase() === lower);
}

function isContextValid() {
  try { return !!chrome.runtime.id; } catch { return false; }
}

function saveHiddenJobs() {
  if (!isContextValid()) return;
  chrome.storage.local.set({ [STORAGE_KEY]: hiddenJobs });
}

function extractJobMeta(li, jobId) {
  const titleEl = li.querySelector(".job-card-list__title--link");
  const companyEl = li.querySelector(".artdeco-entity-lockup__subtitle span");
  const locationEl = li.querySelector(".artdeco-entity-lockup__caption li span");
  const metadataEl = li.querySelector(".artdeco-entity-lockup__metadata li span");
  const timeEl = li.querySelector("time[datetime]");
  // Try multiple selectors for the logo image
  const logoEl = li.querySelector(".job-card-list__logo img[src]")
    || li.querySelector(".ivm-view-attr__img-wrapper img[src]")
    || li.querySelector(".artdeco-entity-lockup__image img[src]")
    || li.querySelector("img.EntityPhoto-square-4[src]");

  const title = titleEl?.textContent?.trim()?.replace(/ with verification$/, "") || "Unknown";
  const company = companyEl?.textContent?.trim() || "Unknown";
  const location = locationEl?.textContent?.trim() || "";
  const metadata = metadataEl?.textContent?.trim() || "";
  const postedAt = timeEl?.getAttribute("datetime") || null;
  const logo = logoEl?.getAttribute("src") || "";
  const url = `https://www.linkedin.com/jobs/view/${jobId}/`;

  return { title, company, location, metadata, postedAt, url, logo, hiddenAt: new Date().toISOString() };
}

function timeAgo(dateStr) {
  if (!dateStr) return "";
  const now = new Date();
  const date = new Date(dateStr);
  const diffMs = now - date;
  const diffMins = Math.floor(diffMs / 60000);
  const diffHours = Math.floor(diffMs / 3600000);
  const diffDays = Math.floor(diffMs / 86400000);
  const diffWeeks = Math.floor(diffDays / 7);
  const diffMonths = Math.floor(diffDays / 30);

  if (diffMins < 1) return "just now";
  if (diffMins < 60) return `${diffMins}m ago`;
  if (diffHours < 24) return `${diffHours}h ago`;
  if (diffDays < 7) return `${diffDays}d ago`;
  if (diffWeeks < 5) return `${diffWeeks}w ago`;
  return `${diffMonths}mo ago`;
}

// In two-column layout, auto-select the next visible card so the right panel updates
function selectNextVisibleCard(element) {
  // Only auto-click when a right-side detail panel exists (two-column layout)
  // Classic layout uses named classes; newer obfuscated layout puts currentJobId in URL
  if (!document.querySelector(".scaffold-layout__detail, .jobs-search__job-details, .jobs-details__main-content")
    && !/[?&]currentJobId=/.test(window.location.search)) return;

  function isVisibleCard(el) {
    return el && el.tagName !== "HR" && el.style.display !== "none"
      && !el.classList.contains("jh-empty-state");
  }

  function clickCard(el) {
    const target = el.querySelector("a[href*='/jobs/view/']")
      || el.querySelector(".job-card-list__title--link")
      || el.querySelector(".job-card-container__link")
      || el.querySelector('[role="button"]')
      || el.querySelector("a")
      || el;
    target.click();
  }

  let sibling = element.nextElementSibling;
  while (sibling) {
    if (isVisibleCard(sibling)) { clickCard(sibling); return; }
    sibling = sibling.nextElementSibling;
  }
  sibling = element.previousElementSibling;
  while (sibling) {
    if (isVisibleCard(sibling)) { clickCard(sibling); return; }
    sibling = sibling.previousElementSibling;
  }
}

// Show "no more job postings" when all cards on the page are hidden
function checkEmptyState() {
  // Strategy 1: li[data-occludable-job-id]
  const s1Cards = document.querySelectorAll("li[data-occludable-job-id]");
  if (s1Cards.length > 0) {
    const anyVisible = [...s1Cards].some(li => li.style.display !== "none");
    const parent = s1Cards[0].closest("ul") || s1Cards[0].parentElement;
    const existing = parent.querySelector(".jh-empty-state");
    if (!anyVisible && !existing) {
      const msg = document.createElement("li");
      msg.className = "jh-empty-state";
      msg.textContent = "No more job postings to display";
      parent.appendChild(msg);
    } else if (anyVisible && existing) {
      existing.remove();
    }
    return;
  }

  // Strategy 2: containers with data-jh-hidden-job
  const s2Hidden = document.querySelectorAll("[data-jh-hidden-job]");
  if (s2Hidden.length === 0) return;
  const parent = s2Hidden[0].parentElement;
  const anyVisible = [...parent.children].some(el =>
    el.tagName !== "HR" && el.style.display !== "none" && !el.classList.contains("jh-empty-state")
  );
  const existing = parent.querySelector(".jh-empty-state");
  if (!anyVisible && !existing) {
    const msg = document.createElement("div");
    msg.className = "jh-empty-state";
    msg.textContent = "No more job postings to display";
    parent.appendChild(msg);
  } else if (anyVisible && existing) {
    existing.remove();
  }
}

function hideJob(jobId, li) {
  hiddenJobs[jobId] = extractJobMeta(li, jobId);
  saveHiddenJobs();
  selectNextVisibleCard(li);
  li.style.transition = "opacity 0.3s ease, max-height 0.3s ease";
  li.style.opacity = "0";
  li.style.maxHeight = li.offsetHeight + "px";
  li.style.overflow = "hidden";
  setTimeout(() => {
    li.style.maxHeight = "0";
    li.style.padding = "0";
    li.style.margin = "0";
  }, 150);
  setTimeout(() => {
    li.style.display = "none";
    checkEmptyState();
  }, 450);
  updateBadge();
}

function unhideJob(jobId) {
  delete hiddenJobs[jobId];
  saveHiddenJobs();
  // Only restore card visibility if not still applied
  if (!appliedJobs[jobId]) {
    // Strategy 1
    const li = document.querySelector(`li[data-occludable-job-id="${jobId}"]`);
    if (li) {
      li.style.display = "";
      li.style.opacity = "";
      li.style.maxHeight = "";
      li.style.overflow = "";
      li.style.padding = "";
      li.style.margin = "";
    }
    // Strategy 2 — restore wrapper and its hidden <hr> separators
    const wrapper = document.querySelector(`[data-jh-hidden-job="${jobId}"]`);
    if (wrapper) {
      wrapper.style.display = "";
      wrapper.style.opacity = "";
      wrapper.style.maxHeight = "";
      wrapper.style.overflow = "";
      wrapper.style.padding = "";
      wrapper.style.margin = "";
      wrapper.removeAttribute("data-jh-hidden-job");
      document.querySelectorAll(`hr[data-jh-hidden-for="${jobId}"]`).forEach(hr => {
        hr.style.display = "";
        hr.removeAttribute("data-jh-hidden-for");
      });
    }
  }
  // Strategy 3 — update detail page state
  if (detailPageState) updateDetailPageState();
  updateBadge();
  checkEmptyState();
}

// Extract job ID from tracking scope buffer data (contains URN like jobPosting:DIGITS)
function extractJobIdFromTrackingScope(el) {
  const attr = el.getAttribute("data-view-tracking-scope");
  if (!attr) return null;
  try {
    const scope = JSON.parse(attr);
    for (const entry of scope) {
      const data = entry.breadcrumb?.content?.data;
      if (!data || !Array.isArray(data)) continue;
      const str = new TextDecoder().decode(new Uint8Array(data));
      const match = str.match(/jobPosting.*?(\d{8,})/);
      if (match) return match[1];
    }
  } catch {}
  return null;
}

// Extract job meta from search-results cards (obfuscated classes)
function extractSearchJobMeta(container, jobId) {
  const dismissBtn = container.querySelector('button[data-view-name="dismiss-job"]');
  const ariaLabel = dismissBtn?.getAttribute("aria-label") || "";
  const titleMatch = ariaLabel.match(/^Dismiss (.+?) job$/);

  const paragraphs = container.querySelectorAll("p");
  const pTexts = [...paragraphs].map(p => p.textContent.trim()).filter(Boolean);

  const title = titleMatch ? titleMatch[1] : (pTexts[0] || "Unknown");
  const company = pTexts.length >= 2 ? pTexts[1] : "Unknown";
  const location = pTexts.length >= 3 ? pTexts[2] : "";
  const logoEl = container.querySelector("figure img[src]");
  const logo = logoEl?.getAttribute("src") || "";

  return { title, company, location, metadata: "", postedAt: null, url: `https://www.linkedin.com/jobs/view/${jobId}/`, logo, hiddenAt: new Date().toISOString() };
}

// Hide a card and its adjacent <hr> separators (for Strategy 2 cards)
function tagHidden(container, jobId) {
  container.setAttribute("data-jh-hidden-job", jobId);
  const prev = container.previousElementSibling;
  if (prev && prev.tagName === "HR") prev.setAttribute("data-jh-hidden-for", jobId);
}

function hideCardWithHr(container, jobId) {
  tagHidden(container, jobId);
  container.style.display = "none";
  const prev = container.previousElementSibling;
  if (prev && prev.tagName === "HR") prev.style.display = "none";
}

function animateHideWithHr(container, jobId) {
  tagHidden(container, jobId);
  const prev = container.previousElementSibling;
  container.style.transition = "opacity 0.2s ease, max-height 0.2s ease";
  container.style.opacity = "0";
  container.style.maxHeight = container.offsetHeight + "px";
  container.style.overflow = "hidden";
  setTimeout(() => {
    container.style.maxHeight = "0";
    container.style.padding = "0";
    container.style.margin = "0";
    if (prev && prev.tagName === "HR") prev.style.display = "none";
  }, 100);
  setTimeout(() => {
    container.style.display = "none";
    checkEmptyState();
  }, 300);
}

// --- Right-click context menu for "Hide all from poster" ---

let activeContextMenu = null;

function removeContextMenu() {
  if (activeContextMenu) {
    activeContextMenu.remove();
    activeContextMenu = null;
  }
}

function showPosterContextMenu(e, posterName, logo) {
  e.preventDefault();
  e.stopPropagation();
  removeContextMenu();

  const menu = document.createElement("div");
  menu.className = "jh-context-menu";
  menu.style.left = e.pageX + "px";
  menu.style.top = e.pageY + "px";

  const item = document.createElement("button");
  item.className = "jh-context-menu-item";
  item.textContent = `Hide all from "${posterName}"`;
  item.addEventListener("click", (ev) => {
    ev.stopPropagation();
    ev.preventDefault();
    removeContextMenu();
    hiddenPosters[posterName] = { hiddenAt: new Date().toISOString(), logo: logo || "" };
    saveHiddenPosters();
    // Re-process to hide all cards from this poster
    processJobCards();
    updateBadge();
  });

  menu.appendChild(item);
  document.body.appendChild(menu);
  activeContextMenu = menu;

  // Close on any click elsewhere
  setTimeout(() => {
    document.addEventListener("click", removeContextMenu, { once: true });
    document.addEventListener("contextmenu", function handler(ev) {
      if (!menu.contains(ev.target)) {
        removeContextMenu();
        document.removeEventListener("contextmenu", handler);
      }
    });
  }, 0);
}

// --- Filter logic ---

const CA_PROVINCES = new Set(["ON","QC","BC","AB","MB","SK","NS","NB","NL","PE","NT","YT","NU"]);
const US_STATES = new Set(["AL","AK","AZ","AR","CA","CO","CT","DE","FL","GA","HI","ID","IL","IN","IA","KS","KY","LA","ME","MD","MA","MI","MN","MS","MO","MT","NE","NV","NH","NJ","NM","NY","NC","ND","OH","OK","OR","PA","RI","SC","SD","TN","TX","UT","VT","VA","WA","WV","WI","WY","DC"]);

function detectCountry(locationText) {
  if (!locationText) return null;
  if (/united states/i.test(locationText)) return "United States";
  if (/canada/i.test(locationText)) return "Canada";
  const match = locationText.match(/,\s*([A-Z]{2})\b/);
  if (match) {
    if (US_STATES.has(match[1])) return "United States";
    if (CA_PROVINCES.has(match[1])) return "Canada";
  }
  return null;
}

function parseTimeToDays(timeText) {
  if (!timeText) return null;
  const t = timeText.toLowerCase();
  if (/hour/.test(t)) return 0;
  let m = t.match(/(\d+)\s*day/);   if (m) return parseInt(m[1]);
  m = t.match(/(\d+)\s*week/);      if (m) return parseInt(m[1]) * 7;
  m = t.match(/(\d+)\s*month/);     if (m) return parseInt(m[1]) * 30;
  return null;
}

function extractLocationText(element) {
  // Strategy 1
  const s1 = element.querySelector(".artdeco-entity-lockup__caption li span");
  if (s1) return s1.textContent.trim();
  // Strategy 2 — location is typically the 3rd paragraph
  const pTexts = [...element.querySelectorAll("p")].map(p => p.textContent.trim()).filter(Boolean);
  if (pTexts.length >= 3) return pTexts[2];
  return "";
}

function extractTimeText(element) {
  const text = element.textContent;
  const match = text.match(/(\d+\s*(?:hours?|days?|weeks?|months?)\s*ago)/i);
  return match ? match[1] : null;
}

function passesFilters(element) {
  const { countries, time } = filterSettings;
  if (countries.length === 0 && !time) return true;

  if (countries.length > 0) {
    const loc = extractLocationText(element);
    if (loc) {
      const country = detectCountry(loc);
      if (country && !countries.includes(country)) return false;
    }
  }

  if (time) {
    const timeText = extractTimeText(element);
    if (timeText) {
      const days = parseTimeToDays(timeText);
      if (days !== null) {
        if (time === "week" && days > 7) return false;
        if (time === "month" && days > 30) return false;
      }
    }
  }

  return true;
}

function hasActiveFilters() {
  return filterSettings.countries.length > 0 || !!filterSettings.time;
}

function createHideButton(svgSize = 16) {
  const hideBtn = document.createElement("button");
  hideBtn.className = "jh-hide-btn";
  hideBtn.title = "Hide this job permanently (right-click: hide poster)";
  hideBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgSize}" height="${svgSize}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="4" y1="4" x2="12" y2="12"/><line x1="12" y1="4" x2="4" y2="12"/></svg>`;
  return hideBtn;
}

function createApplyButton(svgSize = 16) {
  const applyBtn = document.createElement("button");
  applyBtn.className = "jh-apply-btn";
  applyBtn.title = "Mark as applied";
  applyBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${svgSize}" height="${svgSize}" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><polyline points="3.5 8.5 6.5 11.5 12.5 4.5"/></svg>`;
  return applyBtn;
}

function createCardButtonGroup() {
  const group = document.createElement("div");
  group.className = "jh-card-btn-group";
  return group;
}

function processJobCards() {
  // Strategy 1: Search results with data-occludable-job-id on <li> (collections/recommended)
  const listItems = document.querySelectorAll("li[data-occludable-job-id]");
  for (const li of listItems) {
    const jobId = li.getAttribute("data-occludable-job-id");
    if (!jobId) continue;

    // Check poster-level hide
    const companyEl = li.querySelector(".artdeco-entity-lockup__subtitle span");
    const companyName = companyEl?.textContent?.trim() || "";

    if (hiddenJobs[jobId] || isPosterHidden(companyName) || appliedJobs[jobId]) {
      li.style.display = "none";
      li.classList.remove("jh-filtered");
      continue;
    }

    // Filter check
    if (!passesFilters(li)) {
      li.style.display = "none";
      li.classList.add("jh-filtered");
      continue;
    }

    // Restore visibility for previously hidden/filtered cards
    li.classList.remove("jh-filtered");
    if (li.style.display === "none") {
      li.style.display = "";
    }

    if (li.querySelector(".jh-card-btn-group")) continue;

    const linkedinDismiss = li.querySelector(".job-card-container__action");
    if (!linkedinDismiss) continue;

    const btnGroup = createCardButtonGroup();
    const applyBtn = createApplyButton();
    const hideBtn = createHideButton();

    applyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      const meta = extractJobMeta(li, jobId);
      appliedJobs[jobId] = { ...meta, appliedAt: new Date().toISOString() };
      saveAppliedJobs();
      selectNextVisibleCard(li);
      li.style.transition = "opacity 0.3s ease, max-height 0.3s ease";
      li.style.opacity = "0";
      li.style.maxHeight = li.offsetHeight + "px";
      li.style.overflow = "hidden";
      setTimeout(() => { li.style.maxHeight = "0"; li.style.padding = "0"; li.style.margin = "0"; }, 150);
      setTimeout(() => { li.style.display = "none"; checkEmptyState(); }, 450);
      updateAppliedBadge();
    });

    hideBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      hideJob(jobId, li);
    });

    hideBtn.addEventListener("contextmenu", (e) => {
      if (companyName) {
        const logoEl = li.querySelector(".job-card-list__logo img[src]")
          || li.querySelector(".ivm-view-attr__img-wrapper img[src]")
          || li.querySelector(".artdeco-entity-lockup__image img[src]")
          || li.querySelector("img.EntityPhoto-square-4[src]");
        showPosterContextMenu(e, companyName, logoEl?.getAttribute("src") || "");
      }
    });

    btnGroup.appendChild(applyBtn);
    btnGroup.appendChild(hideBtn);
    linkedinDismiss.replaceWith(btnGroup);
  }

  // Strategy 2: Dismiss buttons with data-view-name="dismiss-job" (search-results, main /jobs/)
  // Also re-check already-processed cards (our .jh-card-btn-group) for newly hidden posters
  const s2Candidates = document.querySelectorAll('button[data-view-name="dismiss-job"], .jh-card-btn-group');
  const s2Seen = new Set(); // avoid processing the same container twice
  for (const btn of s2Candidates) {
    // Skip if inside a Strategy 1 card
    if (btn.closest("li[data-occludable-job-id]")) continue;

    const isOurBtn = btn.classList.contains("jh-card-btn-group");

    // Extract job ID — from tracking scope for LinkedIn buttons, from container for ours
    let jobId = null;
    if (!isOurBtn) {
      jobId = extractJobIdFromTrackingScope(btn);
    }

    // Find the card container — walk up to the element that's a sibling of <hr> separators
    const inner = btn.closest('[data-view-name="job-search-job-card"]')
      || btn.closest('[data-view-name="job-card"]')
      || btn.closest("div._368c8df5");
    const container = (function() {
      let el = inner;
      for (let i = 0; i < 5; i++) {
        if (!el) return null;
        const prev = el.previousElementSibling;
        const next = el.nextElementSibling;
        if ((prev && prev.tagName === "HR") || (next && next.tagName === "HR")) return el;
        el = el.parentElement;
      }
      return inner; // fallback
    })();
    if (!container) continue;

    // Deduplicate by container element
    if (s2Seen.has(container)) continue;
    s2Seen.add(container);

    // For our buttons, try to get jobId from the container's hidden-job attr or tracking scope
    if (!jobId && isOurBtn) {
      jobId = container.getAttribute("data-jh-hidden-job") || "";
    }

    // Extract poster name from paragraphs (works even after button replacement)
    const paragraphs = container.querySelectorAll("p");
    const pTexts = [...paragraphs].map(p => p.textContent.trim()).filter(Boolean);
    const posterName = pTexts.length >= 2 ? pTexts[1] : "";

    if ((jobId && (hiddenJobs[jobId] || appliedJobs[jobId])) || isPosterHidden(posterName)) {
      hideCardWithHr(container, jobId || "");
      container.classList.remove("jh-filtered");
      continue;
    }

    // Filter check
    if (!passesFilters(container)) {
      container.style.display = "none";
      container.classList.add("jh-filtered");
      const prevHr = container.previousElementSibling;
      if (prevHr && prevHr.tagName === "HR") prevHr.style.display = "none";
      continue;
    }

    // Restore visibility for previously hidden/filtered cards
    if (container.classList.contains("jh-filtered") || container.style.display === "none") {
      container.style.display = "";
      container.classList.remove("jh-filtered");
      const prev = container.previousElementSibling;
      if (prev && prev.tagName === "HR" && prev.style.display === "none") prev.style.display = "";
    }

    // Already has our button — nothing more to do
    if (isOurBtn) continue;
    if (!jobId) continue;

    // Pre-extract full meta before replacing the button
    const meta = extractSearchJobMeta(container, jobId);

    const btnGroup = createCardButtonGroup();
    const applyBtn = createApplyButton();
    const hideBtn = createHideButton();

    applyBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      appliedJobs[jobId] = { ...meta, appliedAt: new Date().toISOString() };
      saveAppliedJobs();
      selectNextVisibleCard(container);
      animateHideWithHr(container, jobId);
      updateAppliedBadge();
    });

    hideBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      e.preventDefault();
      hiddenJobs[jobId] = meta;
      hiddenJobs[jobId].hiddenAt = new Date().toISOString();
      saveHiddenJobs();
      selectNextVisibleCard(container);
      animateHideWithHr(container, jobId);
      updateBadge();
    });

    hideBtn.addEventListener("contextmenu", (e) => {
      if (posterName) {
        const logoEl = container.querySelector("figure img[src]");
        showPosterContextMenu(e, posterName, logoEl?.getAttribute("src") || meta?.logo || "");
      }
    });

    btnGroup.appendChild(applyBtn);
    btnGroup.appendChild(hideBtn);
    btn.replaceWith(btnGroup);
  }

  // Strategy 3: Job detail page (/jobs/view/ID/)
  processJobDetailPage();

  checkEmptyState();
}

function setDetailBlur(detailPage, blurred) {
  if (blurred) {
    detailPage.classList.add("jh-detail-blurred");
  } else {
    detailPage.classList.remove("jh-detail-blurred");
  }
}

function processJobDetailPage() {
  const match = window.location.pathname.match(/\/jobs\/view\/(\d+)/);
  if (!match) return;
  const jobId = match[1];

  const detailPage = document.querySelector('[data-view-name="job-detail-page"]');
  if (!detailPage) return;
  if (document.querySelector(".jh-detail-btn-group")) return;

  // Extract meta from the detail page
  const companyEl = detailPage.querySelector('a[href*="/company/"]');
  const logoEl = detailPage.querySelector('img[src*="company-logo"], figure[data-view-name="image"] img[src]');
  const h1 = detailPage.querySelector("h1");
  const allPs = detailPage.querySelectorAll("p");
  let title = h1?.textContent?.trim() || "Unknown";
  let locationText = "";
  let company = companyEl?.textContent?.trim() || "Unknown";

  if (title === "Unknown") {
    for (const p of allPs) {
      const text = p.textContent.trim();
      if (text.length > 5 && text.length < 200 && !text.includes("Promoted") && text !== company) {
        title = text.replace(/\s+/g, " ");
        break;
      }
    }
  }
  for (const p of allPs) {
    const text = p.textContent.trim();
    if (text.includes(" · ") && !text.includes("Promoted")) {
      locationText = text.split("·")[0].trim();
      break;
    }
  }

  const meta = {
    title, company, location: locationText,
    metadata: "", postedAt: null,
    url: `https://www.linkedin.com/jobs/view/${jobId}/`,
    logo: logoEl?.getAttribute("src") || ""
  };

  // Create button group container
  const btnGroup = document.createElement("div");
  btnGroup.className = "jh-detail-btn-group";

  // Hide/Unhide button
  const hideBtn = document.createElement("button");
  hideBtn.className = "jh-detail-btn";
  hideBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (hiddenJobs[jobId]) {
      delete hiddenJobs[jobId];
      saveHiddenJobs();
    } else {
      hiddenJobs[jobId] = { ...meta, hiddenAt: new Date().toISOString() };
      saveHiddenJobs();
    }
    updateDetailPageState();
    updateBadge();
  });
  hideBtn.addEventListener("contextmenu", (e) => {
    if (company && company !== "Unknown") {
      showPosterContextMenu(e, company, logoEl?.getAttribute("src") || "");
    }
  });

  // Mark/Unmark applied button
  const applyBtn = document.createElement("button");
  applyBtn.className = "jh-detail-btn";
  applyBtn.addEventListener("click", (e) => {
    e.stopPropagation();
    e.preventDefault();
    if (appliedJobs[jobId]) {
      delete appliedJobs[jobId];
      saveAppliedJobs();
    } else {
      appliedJobs[jobId] = { ...meta, appliedAt: new Date().toISOString() };
      saveAppliedJobs();
    }
    updateDetailPageState();
    updateBadge();
    updateAppliedBadge();
  });

  btnGroup.appendChild(hideBtn);
  btnGroup.appendChild(applyBtn);

  // Place above the floating bottom bar
  const bar = document.getElementById("jh-bottom-bar");
  if (bar) {
    bar.insertAdjacentElement("beforebegin", btnGroup);
  } else {
    document.body.appendChild(btnGroup);
  }

  // Store state for external updates
  detailPageState = { jobId, company, detailPage, btnGroup, hideBtn, applyBtn };
  updateDetailPageState();
}

function updateDetailPageState() {
  if (!detailPageState) return;
  const { jobId, company, detailPage, btnGroup, hideBtn, applyBtn } = detailPageState;

  const isHidden = !!hiddenJobs[jobId] || isPosterHidden(company);
  const isApplied = !!appliedJobs[jobId];
  const isBlurred = isHidden || isApplied;

  // Update button labels
  if (isHidden) {
    hideBtn.textContent = "Unhide job";
    hideBtn.className = "jh-detail-btn jh-detail-btn--unhide";
  } else {
    hideBtn.textContent = "Hide job";
    hideBtn.className = "jh-detail-btn jh-detail-btn--hide";
  }
  if (isApplied) {
    applyBtn.textContent = "Unmark applied";
    applyBtn.className = "jh-detail-btn jh-detail-btn--unapply";
  } else {
    applyBtn.textContent = "Mark applied";
    applyBtn.className = "jh-detail-btn jh-detail-btn--apply";
  }

  // Blur and overlay management
  setDetailBlur(detailPage, isBlurred);
  if (isBlurred) {
    btnGroup.style.display = "none";
    showCenterOverlay(jobId, company, isHidden, isApplied);
  } else {
    btnGroup.style.display = "";
    removeCenterOverlay();
  }
}

function showCenterOverlay(jobId, company, isHidden, isApplied) {
  removeCenterOverlay();

  const overlay = document.createElement("div");
  overlay.className = "jh-detail-center-overlay";
  overlay.id = "jh-detail-center-overlay";

  const card = document.createElement("div");
  card.className = "jh-detail-center-card";

  if (isHidden) {
    const reason = document.createElement("div");
    reason.className = "jh-detail-center-reason";
    const msg = document.createElement("p");
    msg.className = "jh-detail-center-msg";
    msg.textContent = isPosterHidden(company) && !hiddenJobs[jobId]
      ? `Jobs from "${company}" are hidden`
      : "This job is hidden";
    reason.appendChild(msg);
    // Only show unhide button for individually hidden jobs
    if (hiddenJobs[jobId]) {
      const btn = document.createElement("button");
      btn.className = "jh-detail-center-btn jh-detail-center-btn--unhide";
      btn.textContent = "Unhide job";
      btn.addEventListener("click", () => {
        delete hiddenJobs[jobId];
        saveHiddenJobs();
        updateDetailPageState();
        updateBadge();
      });
      reason.appendChild(btn);
    }
    card.appendChild(reason);
  }

  if (isApplied) {
    const reason = document.createElement("div");
    reason.className = "jh-detail-center-reason";
    const msg = document.createElement("p");
    msg.className = "jh-detail-center-msg";
    msg.textContent = "You\u2019ve applied to this job";
    reason.appendChild(msg);
    const btn = document.createElement("button");
    btn.className = "jh-detail-center-btn jh-detail-center-btn--unapply";
    btn.textContent = "Unmark applied";
    btn.addEventListener("click", () => {
      delete appliedJobs[jobId];
      saveAppliedJobs();
      updateDetailPageState();
      updateBadge();
      updateAppliedBadge();
    });
    reason.appendChild(btn);
    card.appendChild(reason);
  }

  overlay.appendChild(card);
  document.body.appendChild(overlay);
}

function removeCenterOverlay() {
  const overlay = document.getElementById("jh-detail-center-overlay");
  if (overlay) overlay.remove();
}

function updateBadge() {
  const jobCount = Object.keys(hiddenJobs).length;
  const posterCount = Object.keys(hiddenPosters).length;
  const widget = document.getElementById("jh-hidden-widget");
  if (!widget) return;
  const parts = [];
  if (jobCount > 0) parts.push(`${jobCount} job${jobCount !== 1 ? "s" : ""}`);
  if (posterCount > 0) parts.push(`${posterCount} poster${posterCount !== 1 ? "s" : ""}`);
  widget.textContent = parts.length > 0 ? `View ${parts.join(", ")} hidden` : "View 0 hidden";
}

function updateAppliedBadge() {
  const count = Object.keys(appliedJobs).length;
  const widget = document.getElementById("jh-applied-widget");
  if (!widget) return;
  widget.textContent = count > 0 ? `View ${count} applied` : "View 0 applied";
}

function detectActiveStrategy() {
  const hasS1 = document.querySelectorAll("li[data-occludable-job-id]").length > 0;
  const hasS2 = document.querySelectorAll('button[data-view-name="dismiss-job"], .jh-card-btn-group').length > 0 && !hasS1;
  const hasS3 = /^\/jobs\/view\/\d+/.test(window.location.pathname);
  // S2 cards that aren't inside S1 containers
  const s2Only = [...document.querySelectorAll('button[data-view-name="dismiss-job"], [data-jh-hidden-job]')]
    .some(el => !el.closest("li[data-occludable-job-id]"));
  if (hasS3) return 3;
  if (hasS1 && !s2Only) return 1;
  if (s2Only && !hasS1) return 2;
  if (hasS1 && s2Only) return 12; // both
  return 0;
}

function updateStrategyIndicator() {
  let badge = document.getElementById("jh-strategy-badge");
  if (!debugMode) {
    if (badge) badge.remove();
    return;
  }
  const strategy = detectActiveStrategy();
  if (!strategy) {
    if (badge) badge.remove();
    return;
  }
  if (!badge) {
    const bar = getOrCreateBottomBar();
    badge = document.createElement("div");
    badge.id = "jh-strategy-badge";
    // Insert at the start so badge is always leftmost
    bar.insertBefore(badge, bar.firstChild);
  }
  const label = strategy === 12 ? "1+2" : String(strategy);
  const tooltips = {
    1: "Strategy 1: List items with data-occludable-job-id",
    2: "Strategy 2: Search result cards with dismiss-job buttons",
    3: "Strategy 3: Job detail page (/jobs/view/)",
    12: "Strategy 1+2: Both list items and search result cards"
  };
  badge.textContent = label;
  badge.title = tooltips[strategy] || `Strategy ${strategy}`;
}

// --- Floating widget ---

function getOrCreateBottomBar() {
  let bar = document.getElementById("jh-bottom-bar");
  if (!bar) {
    bar = document.createElement("div");
    bar.id = "jh-bottom-bar";
    document.body.appendChild(bar);
  }
  return bar;
}

function createFloatingBadge() {
  const bar = getOrCreateBottomBar();

  if (!document.getElementById("jh-filter-btn")) {
    const filterBtn = document.createElement("button");
    filterBtn.id = "jh-filter-btn";
    filterBtn.title = "Filter jobs";
    filterBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 20 20" fill="currentColor"><path fill-rule="evenodd" d="M11.49 3.17c-.38-1.56-2.6-1.56-2.98 0a1.532 1.532 0 01-2.286.948c-1.372-.836-2.942.734-2.106 2.106.54.886.061 2.042-.947 2.287-1.561.379-1.561 2.6 0 2.978a1.532 1.532 0 01.947 2.287c-.836 1.372.734 2.942 2.106 2.106a1.532 1.532 0 012.287.947c.379 1.561 2.6 1.561 2.978 0a1.533 1.533 0 012.287-.947c1.372.836 2.942-.734 2.106-2.106a1.533 1.533 0 01.947-2.287c1.561-.379 1.561-2.6 0-2.978a1.532 1.532 0 01-.947-2.287c.836-1.372-.734-2.942-2.106-2.106a1.532 1.532 0 01-2.287-.947zM10 13a3 3 0 100-6 3 3 0 000 6z" clip-rule="evenodd"/></svg>`;
    filterBtn.addEventListener("click", (e) => {
      e.stopPropagation();
      toggleFilterPopup();
    });
    bar.appendChild(filterBtn);
    updateFilterBtnState();
  }

  if (!document.getElementById("jh-hidden-widget")) {
    const widget = document.createElement("button");
    widget.id = "jh-hidden-widget";
    widget.textContent = "View 0 hidden";
    widget.addEventListener("click", openModal);
    bar.appendChild(widget);
    updateBadge();
  }

  if (!document.getElementById("jh-applied-widget")) {
    const appliedWidget = document.createElement("button");
    appliedWidget.id = "jh-applied-widget";
    appliedWidget.textContent = "View 0 applied";
    appliedWidget.addEventListener("click", openAppliedModal);
    bar.appendChild(appliedWidget);
    updateAppliedBadge();
  }
}

function updateFilterBtnState() {
  const btn = document.getElementById("jh-filter-btn");
  if (!btn) return;
  if (hasActiveFilters()) {
    btn.classList.add("jh-filter-active");
  } else {
    btn.classList.remove("jh-filter-active");
  }
}

function toggleFilterPopup() {
  if (document.getElementById("jh-filter-backdrop")) {
    closeFilterPopup();
  } else {
    openFilterPopup();
  }
}

function openFilterPopup() {
  closeFilterPopup();

  const backdrop = document.createElement("div");
  backdrop.id = "jh-filter-backdrop";
  backdrop.style.cssText = "position:fixed;inset:0;z-index:2147483647;";
  backdrop.addEventListener("click", closeFilterPopup);

  const popup = document.createElement("div");
  popup.id = "jh-filter-popup";
  popup.style.cssText = "position:fixed;bottom:64px;left:16px;background:#fff;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,0.2);width:220px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;overflow:hidden;z-index:2147483647;";
  popup.addEventListener("click", e => e.stopPropagation());

  // Header
  const header = document.createElement("div");
  header.style.cssText = "display:flex;align-items:center;justify-content:space-between;padding:12px 16px;border-bottom:1px solid #e5e7eb;";
  const title = document.createElement("span");
  title.style.cssText = "font-size:14px;font-weight:700;color:#1f2937;";
  title.textContent = "Filters";
  const closeBtn = document.createElement("button");
  closeBtn.style.cssText = "background:transparent;border:none;color:#6b7280;cursor:pointer;padding:2px;border-radius:4px;display:flex;align-items:center;justify-content:center;";
  closeBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round"><line x1="4" y1="4" x2="12" y2="12"/><line x1="12" y1="4" x2="4" y2="12"/></svg>`;
  closeBtn.addEventListener("click", closeFilterPopup);
  header.appendChild(title);
  header.appendChild(closeBtn);
  popup.appendChild(header);

  // Country section
  const sectionStyle = "padding:12px 16px;border-bottom:1px solid #f3f4f6;";
  const sectionTitleStyle = "font-size:11px;font-weight:700;color:#9ca3af;text-transform:uppercase;letter-spacing:0.5px;margin-bottom:8px;";
  const optionStyle = "display:flex;align-items:center;gap:8px;padding:4px 0;font-size:13px;color:#374151;cursor:pointer;";

  const countrySection = document.createElement("div");
  countrySection.style.cssText = sectionStyle;
  const countryTitle = document.createElement("div");
  countryTitle.style.cssText = sectionTitleStyle;
  countryTitle.textContent = "Country";
  countrySection.appendChild(countryTitle);

  for (const country of ["United States", "Canada"]) {
    const label = document.createElement("label");
    label.style.cssText = optionStyle;
    const cb = document.createElement("input");
    cb.type = "checkbox";
    cb.style.cssText = "margin:0;cursor:pointer;";
    cb.checked = filterSettings.countries.includes(country);
    cb.addEventListener("change", () => {
      if (cb.checked) {
        if (!filterSettings.countries.includes(country)) filterSettings.countries.push(country);
      } else {
        filterSettings.countries = filterSettings.countries.filter(c => c !== country);
      }
      saveFilterSettings();
      updateFilterBtnState();
      processJobCards();
    });
    const span = document.createElement("span");
    span.textContent = country;
    label.appendChild(cb);
    label.appendChild(span);
    countrySection.appendChild(label);
  }
  popup.appendChild(countrySection);

  // Time section
  const timeSection = document.createElement("div");
  timeSection.style.cssText = sectionStyle + "border-bottom:none;";
  const timeTitle = document.createElement("div");
  timeTitle.style.cssText = sectionTitleStyle;
  timeTitle.textContent = "Posted";
  timeSection.appendChild(timeTitle);

  for (const [value, label] of [["", "Any time"], ["week", "This week"], ["month", "This month"]]) {
    const optLabel = document.createElement("label");
    optLabel.style.cssText = optionStyle;
    const radio = document.createElement("input");
    radio.type = "radio";
    radio.name = "jh-time-filter";
    radio.style.cssText = "margin:0;cursor:pointer;";
    radio.checked = (filterSettings.time || "") === value;
    radio.addEventListener("change", () => {
      filterSettings.time = value || null;
      saveFilterSettings();
      updateFilterBtnState();
      processJobCards();
    });
    const span = document.createElement("span");
    span.textContent = label;
    optLabel.appendChild(radio);
    optLabel.appendChild(span);
    timeSection.appendChild(optLabel);
  }
  popup.appendChild(timeSection);

  backdrop.appendChild(popup);
  document.body.appendChild(backdrop);
}

function closeFilterPopup() {
  document.getElementById("jh-filter-backdrop")?.remove();
}

// --- Shadow DOM host for modal/confirm dialogs ---
// Isolates our UI from LinkedIn's page-level CSS so it looks identical everywhere.

let shadowHost = null;
let shadowRoot = null;

function getShadowRoot() {
  if (shadowRoot) return shadowRoot;
  if (!isContextValid()) return null;
  shadowHost = document.createElement("div");
  shadowHost.id = "jh-shadow-host";
  shadowHost.style.cssText = "position:fixed;top:0;left:0;width:0;height:0;z-index:2147483647;pointer-events:none;";
  document.body.appendChild(shadowHost);
  shadowRoot = shadowHost.attachShadow({ mode: "open" });
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = chrome.runtime.getURL("linkedin-hide.css");
  shadowRoot.appendChild(link);
  return shadowRoot;
}

// --- Confirm dialog ---

function showConfirmDialog(message, onConfirm) {
  const root = getShadowRoot();
  if (!root) return;
  root.getElementById("jh-confirm-overlay")?.remove();

  const overlay = document.createElement("div");
  overlay.id = "jh-confirm-overlay";
  overlay.style.pointerEvents = "auto";

  const dialog = document.createElement("div");
  dialog.id = "jh-confirm-dialog";

  const msg = document.createElement("p");
  msg.id = "jh-confirm-msg";
  msg.textContent = message;

  const actions = document.createElement("div");
  actions.id = "jh-confirm-actions";

  const cancelBtn = document.createElement("button");
  cancelBtn.className = "jh-confirm-cancel";
  cancelBtn.textContent = "Cancel";
  cancelBtn.addEventListener("click", () => overlay.remove());

  const confirmBtn = document.createElement("button");
  confirmBtn.className = "jh-confirm-ok";
  confirmBtn.textContent = "Yes, do it";
  confirmBtn.addEventListener("click", () => {
    overlay.remove();
    onConfirm();
  });

  actions.appendChild(cancelBtn);
  actions.appendChild(confirmBtn);
  dialog.appendChild(msg);
  dialog.appendChild(actions);
  overlay.appendChild(dialog);
  root.appendChild(overlay);

  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) overlay.remove();
  });
}

// --- Modal for viewing hidden jobs ---

async function openModal() {
  await Promise.all([loadHiddenJobs(), loadHiddenPosters()]);
  updateBadge();
  const root = getShadowRoot();
  if (!root) return;
  root.getElementById("jh-modal-overlay")?.remove();

  let activeTab = "jobs"; // "jobs" or "posters"

  const allJobEntries = Object.entries(hiddenJobs).sort((a, b) => {
    return (b[1].hiddenAt || "").localeCompare(a[1].hiddenAt || "");
  });

  let allPosterEntries = Object.entries(hiddenPosters).sort((a, b) => {
    return (b[1].hiddenAt || "").localeCompare(a[1].hiddenAt || "");
  });

  const selectedJobIds = new Set();
  const selectedPosterNames = new Set();
  let searchQuery = "";
  let perPage = 15;
  let currentPage = 1;

  function getFilteredJobEntries() {
    if (!searchQuery) return allJobEntries;
    const q = searchQuery.toLowerCase();
    return allJobEntries.filter(([, meta]) =>
      (meta.title || "").toLowerCase().includes(q) ||
      (meta.company || "").toLowerCase().includes(q) ||
      (meta.location || "").toLowerCase().includes(q)
    );
  }

  function getFilteredPosterEntries() {
    if (!searchQuery) return allPosterEntries;
    const q = searchQuery.toLowerCase();
    return allPosterEntries.filter(([name]) => name.toLowerCase().includes(q));
  }

  // Build DOM
  const overlay = document.createElement("div");
  overlay.id = "jh-modal-overlay";
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModal();
  });

  const modal = document.createElement("div");
  modal.id = "jh-modal";

  // Header
  const header = document.createElement("div");
  header.id = "jh-modal-header";

  const headerLeft = document.createElement("div");
  headerLeft.id = "jh-modal-header-left";

  // Tabs
  const tabBar = document.createElement("div");
  tabBar.className = "jh-modal-tabs";

  const jobsTab = document.createElement("button");
  jobsTab.className = "jh-modal-tab jh-modal-tab--active";
  jobsTab.dataset.tab = "jobs";

  const postersTab = document.createElement("button");
  postersTab.className = "jh-modal-tab";
  postersTab.dataset.tab = "posters";

  function updateTabLabels() {
    const jobCount = getFilteredJobEntries().length;
    jobsTab.textContent = `Hidden Jobs (${jobCount}${activeTab === "jobs" && searchQuery ? " filtered" : ""})`;
    const posterCount = getFilteredPosterEntries().length;
    postersTab.textContent = `Hidden Posters (${posterCount}${activeTab === "posters" && searchQuery ? " filtered" : ""})`;
  }

  jobsTab.addEventListener("click", () => {
    if (activeTab === "jobs") return;
    activeTab = "jobs";
    jobsTab.classList.add("jh-modal-tab--active");
    postersTab.classList.remove("jh-modal-tab--active");
    searchInput.placeholder = "Search hidden jobs...";
    searchInput.value = "";
    searchQuery = "";
    currentPage = 1;
    renderActiveTab();
  });

  postersTab.addEventListener("click", () => {
    if (activeTab === "posters") return;
    activeTab = "posters";
    postersTab.classList.add("jh-modal-tab--active");
    jobsTab.classList.remove("jh-modal-tab--active");
    searchInput.placeholder = "Search hidden posters...";
    searchInput.value = "";
    searchQuery = "";
    currentPage = 1;
    renderActiveTab();
  });

  tabBar.appendChild(jobsTab);
  tabBar.appendChild(postersTab);

  const searchWrap = document.createElement("div");
  searchWrap.id = "jh-modal-search-wrap";
  const searchInput = document.createElement("input");
  searchInput.id = "jh-modal-search";
  searchInput.type = "text";
  searchInput.placeholder = "Search hidden jobs...";
  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value.trim();
    currentPage = 1;
    renderActiveTab();
  });
  searchWrap.appendChild(searchInput);

  headerLeft.appendChild(tabBar);
  headerLeft.appendChild(searchWrap);

  const closeBtn = document.createElement("button");
  closeBtn.id = "jh-modal-close";
  closeBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="5" y1="5" x2="15" y2="15"/><line x1="15" y1="5" x2="5" y2="15"/></svg>`;
  closeBtn.addEventListener("click", closeModal);

  header.appendChild(headerLeft);
  header.appendChild(closeBtn);
  modal.appendChild(header);

  // Toolbar (for jobs tab)
  const toolbar = document.createElement("div");
  toolbar.id = "jh-modal-toolbar";

  const selectAllLabel = document.createElement("label");
  selectAllLabel.id = "jh-modal-select-all-label";
  const selectAllCb = document.createElement("input");
  selectAllCb.type = "checkbox";
  selectAllCb.id = "jh-modal-select-all";
  selectAllLabel.appendChild(selectAllCb);
  selectAllLabel.appendChild(document.createTextNode(" Select all"));

  const toolbarActions = document.createElement("div");
  toolbarActions.id = "jh-modal-toolbar-actions";

  const unhideSelBtn = document.createElement("button");
  unhideSelBtn.id = "jh-modal-unhide-selected";
  unhideSelBtn.textContent = "Unhide Selected";
  unhideSelBtn.disabled = true;

  const clearAllBtn = document.createElement("button");
  clearAllBtn.id = "jh-modal-clear-all";
  clearAllBtn.textContent = "Clear All";

  toolbarActions.appendChild(unhideSelBtn);
  toolbarActions.appendChild(clearAllBtn);
  toolbar.appendChild(selectAllLabel);
  toolbar.appendChild(toolbarActions);
  modal.appendChild(toolbar);

  // List container
  const list = document.createElement("div");
  list.id = "jh-modal-list";
  modal.appendChild(list);

  // Pagination bar
  const paginationBar = document.createElement("div");
  paginationBar.id = "jh-modal-pagination";

  const pageInfo = document.createElement("span");
  pageInfo.id = "jh-modal-page-info";

  const pageControls = document.createElement("div");
  pageControls.id = "jh-modal-page-controls";

  const prevBtn = document.createElement("button");
  prevBtn.className = "jh-page-btn";
  prevBtn.textContent = "Prev";
  prevBtn.addEventListener("click", () => {
    if (currentPage > 1) { currentPage--; renderActiveTab(); }
  });

  const nextBtn = document.createElement("button");
  nextBtn.className = "jh-page-btn";
  nextBtn.textContent = "Next";
  nextBtn.addEventListener("click", () => {
    const filtered = activeTab === "jobs" ? getFilteredJobEntries() : getFilteredPosterEntries();
    if (currentPage < Math.ceil(filtered.length / perPage)) { currentPage++; renderActiveTab(); }
  });

  const perPageSelect = document.createElement("select");
  perPageSelect.id = "jh-modal-per-page";
  for (const n of [15, 25, 50]) {
    const opt = document.createElement("option");
    opt.value = n;
    opt.textContent = `${n} / page`;
    if (n === perPage) opt.selected = true;
    perPageSelect.appendChild(opt);
  }
  perPageSelect.addEventListener("change", () => {
    perPage = parseInt(perPageSelect.value);
    currentPage = 1;
    renderActiveTab();
  });

  pageControls.appendChild(prevBtn);
  pageControls.appendChild(nextBtn);
  pageControls.appendChild(perPageSelect);
  paginationBar.appendChild(pageInfo);
  paginationBar.appendChild(pageControls);
  modal.appendChild(paginationBar);

  overlay.appendChild(modal);
  overlay.style.pointerEvents = "auto";
  root.appendChild(overlay);

  // --- Helpers ---

  function getSelectedSet() {
    return activeTab === "jobs" ? selectedJobIds : selectedPosterNames;
  }

  function toggleSelect(id, row, cb, forceState) {
    const set = getSelectedSet();
    const isSelected = forceState !== undefined ? forceState : !set.has(id);
    if (isSelected) {
      set.add(id);
      row.classList.add("jh-modal-row--selected");
      cb.checked = true;
    } else {
      set.delete(id);
      row.classList.remove("jh-modal-row--selected");
      cb.checked = false;
    }
    updateToolbarState();
  }

  function updateToolbarState() {
    const set = getSelectedSet();
    const visibleRows = list.querySelectorAll(".jh-modal-row");
    const count = set.size;
    const itemLabel = activeTab === "jobs" ? "Unhide" : "Remove";
    unhideSelBtn.disabled = count === 0;
    unhideSelBtn.textContent = count > 0 ? `${itemLabel} Selected (${count})` : `${itemLabel} Selected`;
    const visibleCount = visibleRows.length;
    const visibleSelected = [...visibleRows].filter(r => set.has(r.dataset.id)).length;
    selectAllCb.checked = visibleCount > 0 && visibleSelected === visibleCount;
    selectAllCb.indeterminate = visibleSelected > 0 && visibleSelected < visibleCount;
  }

  function removeJobIds(jobIds) {
    for (const id of jobIds) {
      unhideJob(id);
      selectedJobIds.delete(id);
      const idx = allJobEntries.findIndex(([eid]) => eid === id);
      if (idx !== -1) allJobEntries.splice(idx, 1);
    }
    const filtered = getFilteredJobEntries();
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    if (currentPage > totalPages) currentPage = totalPages;
    renderActiveTab();
  }

  function removePosterNames(names) {
    for (const name of names) {
      delete hiddenPosters[name];
      selectedPosterNames.delete(name);
      const idx = allPosterEntries.findIndex(([n]) => n === name);
      if (idx !== -1) allPosterEntries.splice(idx, 1);
    }
    saveHiddenPosters();
    processJobCards();
    updateBadge();
    const filtered = getFilteredPosterEntries();
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    if (currentPage > totalPages) currentPage = totalPages;
    renderActiveTab();
  }

  // Select all handler
  selectAllCb.addEventListener("change", () => {
    const visibleRows = list.querySelectorAll(".jh-modal-row");
    visibleRows.forEach((row) => {
      const cb = row.querySelector(".jh-modal-cb");
      toggleSelect(row.dataset.id, row, cb, selectAllCb.checked);
    });
  });

  // Unhide/Remove selected
  unhideSelBtn.addEventListener("click", () => {
    const set = getSelectedSet();
    if (set.size === 0) return;
    const ids = [...set];
    if (activeTab === "jobs") {
      showConfirmDialog(`Unhide ${ids.length} job${ids.length > 1 ? "s" : ""}?`, () => removeJobIds(ids));
    } else {
      showConfirmDialog(`Remove ${ids.length} poster${ids.length > 1 ? "s" : ""}?`, () => removePosterNames(ids));
    }
  });

  // Clear all
  clearAllBtn.addEventListener("click", () => {
    if (activeTab === "jobs") {
      const ids = getFilteredJobEntries().map(([id]) => id);
      if (ids.length === 0) return;
      const label = searchQuery ? `Unhide ${ids.length} filtered jobs?` : `Unhide all ${ids.length} jobs?`;
      showConfirmDialog(label, () => removeJobIds(ids));
    } else {
      const names = getFilteredPosterEntries().map(([n]) => n);
      if (names.length === 0) return;
      const label = searchQuery ? `Remove ${names.length} filtered posters?` : `Remove all ${names.length} posters?`;
      showConfirmDialog(label, () => removePosterNames(names));
    }
  });

  // --- Render dispatcher ---

  function renderActiveTab() {
    updateTabLabels();
    if (activeTab === "jobs") {
      renderJobsList();
    } else {
      renderPostersList();
    }
  }

  // --- Render Jobs Tab ---

  function renderJobsList() {
    list.innerHTML = "";
    toolbar.style.display = "";
    const filtered = getFilteredJobEntries();
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    if (currentPage > totalPages) currentPage = totalPages;

    if (filtered.length === 0) {
      toolbar.style.display = "none";
      paginationBar.style.display = "none";
      const empty = document.createElement("div");
      empty.id = "jh-modal-empty";
      empty.textContent = searchQuery ? "No matches found." : "No hidden jobs yet.";
      list.appendChild(empty);
      return;
    }

    paginationBar.style.display = "";

    const start = (currentPage - 1) * perPage;
    const pageEntries = filtered.slice(start, start + perPage);

    for (const [jobId, meta] of pageEntries) {
      const row = document.createElement("div");
      row.className = "jh-modal-row" + (selectedJobIds.has(jobId) ? " jh-modal-row--selected" : "");
      row.dataset.id = jobId;

      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "jh-modal-cb";
      cb.checked = selectedJobIds.has(jobId);
      cb.addEventListener("change", () => toggleSelect(jobId, row, cb));

      // Logo — click to toggle selection
      const logoWrap = document.createElement("div");
      logoWrap.className = "jh-modal-logo";
      logoWrap.addEventListener("click", (e) => {
        e.preventDefault();
        toggleSelect(jobId, row, cb);
      });
      if (meta.logo) {
        const img = document.createElement("img");
        img.src = meta.logo;
        img.alt = "";
        img.loading = "lazy";
        logoWrap.appendChild(img);
      } else {
        logoWrap.classList.add("jh-modal-logo--placeholder");
        logoWrap.textContent = (meta.company || "?")[0].toUpperCase();
      }

      const info = document.createElement("a");
      info.className = "jh-modal-job-link";
      info.href = meta.url || `https://www.linkedin.com/jobs/view/${jobId}/`;
      info.target = "_blank";
      info.rel = "noopener";

      const jobTitle = document.createElement("span");
      jobTitle.className = "jh-modal-job-title";
      jobTitle.textContent = meta.title || "Unknown";

      const jobCompany = document.createElement("span");
      jobCompany.className = "jh-modal-job-company";
      jobCompany.textContent = meta.company || "Unknown";

      const details = [];
      if (meta.location) details.push(meta.location);
      if (meta.metadata) details.push(meta.metadata);
      const detailLine = document.createElement("span");
      detailLine.className = "jh-modal-job-detail";
      detailLine.textContent = details.join(" · ");

      const timeLine = document.createElement("span");
      timeLine.className = "jh-modal-job-time";
      const parts = [];
      if (meta.postedAt) parts.push("Posted " + timeAgo(meta.postedAt));
      if (meta.hiddenAt) parts.push("Hidden " + timeAgo(meta.hiddenAt));
      timeLine.textContent = parts.join(" · ");

      info.appendChild(jobTitle);
      info.appendChild(jobCompany);

      // Right-side meta
      const metaDiv = document.createElement("div");
      metaDiv.className = "jh-modal-job-meta";
      if (detailLine.textContent) metaDiv.appendChild(detailLine);
      if (timeLine.textContent) metaDiv.appendChild(timeLine);

      row.appendChild(cb);
      row.appendChild(logoWrap);
      row.appendChild(info);
      row.appendChild(metaDiv);
      list.appendChild(row);
    }

    // Pagination info
    const end = Math.min(start + perPage, filtered.length);
    pageInfo.textContent = `${start + 1}-${end} of ${filtered.length}`;
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = currentPage >= totalPages;

    updateToolbarState();
  }

  // --- Render Posters Tab ---

  function renderPostersList() {
    list.innerHTML = "";
    toolbar.style.display = "";
    const filtered = getFilteredPosterEntries();
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    if (currentPage > totalPages) currentPage = totalPages;

    if (filtered.length === 0) {
      toolbar.style.display = "none";
      paginationBar.style.display = "none";
      const empty = document.createElement("div");
      empty.id = "jh-modal-empty";
      empty.textContent = searchQuery ? "No matches found." : "No hidden posters yet. Right-click a red X to hide all jobs from a poster.";
      list.appendChild(empty);
      return;
    }

    paginationBar.style.display = "";

    const start = (currentPage - 1) * perPage;
    const pageEntries = filtered.slice(start, start + perPage);

    for (const [posterName, meta] of pageEntries) {
      const row = document.createElement("div");
      row.className = "jh-modal-row jh-poster-row" + (selectedPosterNames.has(posterName) ? " jh-modal-row--selected" : "");
      row.dataset.id = posterName;

      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "jh-modal-cb";
      cb.checked = selectedPosterNames.has(posterName);
      cb.addEventListener("change", () => toggleSelect(posterName, row, cb));

      // Logo — click to toggle selection
      const logoWrap = document.createElement("div");
      logoWrap.className = "jh-modal-logo";
      logoWrap.addEventListener("click", (e) => {
        e.preventDefault();
        toggleSelect(posterName, row, cb);
      });
      if (meta.logo) {
        const img = document.createElement("img");
        img.src = meta.logo;
        img.alt = "";
        img.loading = "lazy";
        logoWrap.appendChild(img);
      } else {
        logoWrap.classList.add("jh-modal-logo--placeholder");
        logoWrap.textContent = (posterName || "?")[0].toUpperCase();
      }

      const info = document.createElement("div");
      info.className = "jh-poster-info";

      const name = document.createElement("span");
      name.className = "jh-modal-job-title";
      name.textContent = posterName;

      const time = document.createElement("span");
      time.className = "jh-modal-job-time";
      time.textContent = meta.hiddenAt ? "Hidden " + timeAgo(meta.hiddenAt) : "";

      info.appendChild(name);
      info.appendChild(time);

      const removeBtn = document.createElement("button");
      removeBtn.className = "jh-poster-remove-btn";
      removeBtn.textContent = "Remove";
      removeBtn.addEventListener("click", () => {
        showConfirmDialog(`Unhide all jobs from "${posterName}"?`, () => removePosterNames([posterName]));
      });

      row.appendChild(cb);
      row.appendChild(logoWrap);
      row.appendChild(info);
      row.appendChild(removeBtn);
      list.appendChild(row);
    }

    // Pagination info
    const end = Math.min(start + perPage, filtered.length);
    pageInfo.textContent = `${start + 1}-${end} of ${filtered.length}`;
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = currentPage >= totalPages;

    updateToolbarState();
  }

  renderActiveTab();
  searchInput.focus();
}

function closeModal() {
  getShadowRoot()?.getElementById("jh-modal-overlay")?.remove();
}

// --- Applied Jobs Modal ---

async function openAppliedModal() {
  await loadAppliedJobs();
  updateAppliedBadge();
  const root = getShadowRoot();
  if (!root) return;
  root.getElementById("jh-modal-overlay")?.remove();

  const allAppliedEntries = Object.entries(appliedJobs).sort((a, b) => {
    return (b[1].appliedAt || "").localeCompare(a[1].appliedAt || "");
  });

  const selectedIds = new Set();
  let searchQuery = "";
  let perPage = 15;
  let currentPage = 1;

  function getFilteredEntries() {
    if (!searchQuery) return allAppliedEntries;
    const q = searchQuery.toLowerCase();
    return allAppliedEntries.filter(([, meta]) =>
      (meta.title || "").toLowerCase().includes(q) ||
      (meta.company || "").toLowerCase().includes(q) ||
      (meta.location || "").toLowerCase().includes(q)
    );
  }

  // Build DOM (same structure as hidden modal, no tabs)
  const overlay = document.createElement("div");
  overlay.id = "jh-modal-overlay";
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) closeModal();
  });

  const modal = document.createElement("div");
  modal.id = "jh-modal";

  // Header
  const header = document.createElement("div");
  header.id = "jh-modal-header";

  const headerLeft = document.createElement("div");
  headerLeft.id = "jh-modal-header-left";

  const title = document.createElement("h2");
  title.id = "jh-modal-title";
  title.style.cssText = "font-size:18px;font-weight:700;color:#1f2937;margin:0 0 10px;";

  const searchWrap = document.createElement("div");
  searchWrap.id = "jh-modal-search-wrap";
  const searchInput = document.createElement("input");
  searchInput.id = "jh-modal-search";
  searchInput.type = "text";
  searchInput.placeholder = "Search applied jobs...";
  searchInput.addEventListener("input", () => {
    searchQuery = searchInput.value.trim();
    currentPage = 1;
    renderList();
  });
  searchWrap.appendChild(searchInput);

  headerLeft.appendChild(title);
  headerLeft.appendChild(searchWrap);

  const closeBtn = document.createElement("button");
  closeBtn.id = "jh-modal-close";
  closeBtn.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><line x1="5" y1="5" x2="15" y2="15"/><line x1="15" y1="5" x2="5" y2="15"/></svg>`;
  closeBtn.addEventListener("click", closeModal);

  header.appendChild(headerLeft);
  header.appendChild(closeBtn);
  modal.appendChild(header);

  // Toolbar
  const toolbar = document.createElement("div");
  toolbar.id = "jh-modal-toolbar";

  const selectAllLabel = document.createElement("label");
  selectAllLabel.id = "jh-modal-select-all-label";
  const selectAllCb = document.createElement("input");
  selectAllCb.type = "checkbox";
  selectAllCb.id = "jh-modal-select-all";
  selectAllLabel.appendChild(selectAllCb);
  selectAllLabel.appendChild(document.createTextNode(" Select all"));

  const toolbarActions = document.createElement("div");
  toolbarActions.id = "jh-modal-toolbar-actions";

  const unmarkSelBtn = document.createElement("button");
  unmarkSelBtn.id = "jh-modal-unhide-selected";
  unmarkSelBtn.textContent = "Unmark Selected";
  unmarkSelBtn.disabled = true;

  const clearAllBtn = document.createElement("button");
  clearAllBtn.id = "jh-modal-clear-all";
  clearAllBtn.textContent = "Clear All";

  toolbarActions.appendChild(unmarkSelBtn);
  toolbarActions.appendChild(clearAllBtn);
  toolbar.appendChild(selectAllLabel);
  toolbar.appendChild(toolbarActions);
  modal.appendChild(toolbar);

  // List
  const list = document.createElement("div");
  list.id = "jh-modal-list";
  modal.appendChild(list);

  // Pagination
  const paginationBar = document.createElement("div");
  paginationBar.id = "jh-modal-pagination";

  const pageInfo = document.createElement("span");
  pageInfo.id = "jh-modal-page-info";

  const pageControls = document.createElement("div");
  pageControls.id = "jh-modal-page-controls";

  const prevBtn = document.createElement("button");
  prevBtn.className = "jh-page-btn";
  prevBtn.textContent = "Prev";
  prevBtn.addEventListener("click", () => {
    if (currentPage > 1) { currentPage--; renderList(); }
  });

  const nextBtn = document.createElement("button");
  nextBtn.className = "jh-page-btn";
  nextBtn.textContent = "Next";
  nextBtn.addEventListener("click", () => {
    const filtered = getFilteredEntries();
    if (currentPage < Math.ceil(filtered.length / perPage)) { currentPage++; renderList(); }
  });

  const perPageSelect = document.createElement("select");
  perPageSelect.id = "jh-modal-per-page";
  for (const n of [15, 25, 50]) {
    const opt = document.createElement("option");
    opt.value = n;
    opt.textContent = `${n} / page`;
    if (n === perPage) opt.selected = true;
    perPageSelect.appendChild(opt);
  }
  perPageSelect.addEventListener("change", () => {
    perPage = parseInt(perPageSelect.value);
    currentPage = 1;
    renderList();
  });

  pageControls.appendChild(prevBtn);
  pageControls.appendChild(nextBtn);
  pageControls.appendChild(perPageSelect);
  paginationBar.appendChild(pageInfo);
  paginationBar.appendChild(pageControls);
  modal.appendChild(paginationBar);

  overlay.appendChild(modal);
  overlay.style.pointerEvents = "auto";
  root.appendChild(overlay);

  // --- Helpers ---

  function toggleSelect(id, row, cb, forceState) {
    const isSelected = forceState !== undefined ? forceState : !selectedIds.has(id);
    if (isSelected) {
      selectedIds.add(id);
      row.classList.add("jh-modal-row--selected");
      cb.checked = true;
    } else {
      selectedIds.delete(id);
      row.classList.remove("jh-modal-row--selected");
      cb.checked = false;
    }
    updateToolbarState();
  }

  function updateToolbarState() {
    const visibleRows = list.querySelectorAll(".jh-modal-row");
    const count = selectedIds.size;
    unmarkSelBtn.disabled = count === 0;
    unmarkSelBtn.textContent = count > 0 ? `Unmark Selected (${count})` : "Unmark Selected";
    const visibleCount = visibleRows.length;
    const visibleSelected = [...visibleRows].filter(r => selectedIds.has(r.dataset.id)).length;
    selectAllCb.checked = visibleCount > 0 && visibleSelected === visibleCount;
    selectAllCb.indeterminate = visibleSelected > 0 && visibleSelected < visibleCount;
  }

  function removeAppliedIds(ids) {
    for (const id of ids) {
      delete appliedJobs[id];
      selectedIds.delete(id);
      const idx = allAppliedEntries.findIndex(([eid]) => eid === id);
      if (idx !== -1) allAppliedEntries.splice(idx, 1);
    }
    saveAppliedJobs();
    processJobCards();
    if (detailPageState) updateDetailPageState();
    updateBadge();
    updateAppliedBadge();
    const filtered = getFilteredEntries();
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    if (currentPage > totalPages) currentPage = totalPages;
    renderList();
  }

  selectAllCb.addEventListener("change", () => {
    const visibleRows = list.querySelectorAll(".jh-modal-row");
    visibleRows.forEach((row) => {
      const cb = row.querySelector(".jh-modal-cb");
      toggleSelect(row.dataset.id, row, cb, selectAllCb.checked);
    });
  });

  unmarkSelBtn.addEventListener("click", () => {
    if (selectedIds.size === 0) return;
    const ids = [...selectedIds];
    showConfirmDialog(`Unmark ${ids.length} applied job${ids.length > 1 ? "s" : ""}?`, () => removeAppliedIds(ids));
  });

  clearAllBtn.addEventListener("click", () => {
    const ids = getFilteredEntries().map(([id]) => id);
    if (ids.length === 0) return;
    const label = searchQuery ? `Unmark ${ids.length} filtered jobs?` : `Unmark all ${ids.length} applied jobs?`;
    showConfirmDialog(label, () => removeAppliedIds(ids));
  });

  function renderList() {
    list.innerHTML = "";
    const filtered = getFilteredEntries();
    title.textContent = `Applied Jobs (${filtered.length}${searchQuery ? " filtered" : ""})`;
    const totalPages = Math.max(1, Math.ceil(filtered.length / perPage));
    if (currentPage > totalPages) currentPage = totalPages;

    if (filtered.length === 0) {
      toolbar.style.display = "none";
      paginationBar.style.display = "none";
      const empty = document.createElement("div");
      empty.id = "jh-modal-empty";
      empty.textContent = searchQuery ? "No matches found." : "No applied jobs yet.";
      list.appendChild(empty);
      return;
    }

    toolbar.style.display = "";
    paginationBar.style.display = "";

    const start = (currentPage - 1) * perPage;
    const pageEntries = filtered.slice(start, start + perPage);

    for (const [jobId, meta] of pageEntries) {
      const row = document.createElement("div");
      row.className = "jh-modal-row" + (selectedIds.has(jobId) ? " jh-modal-row--selected" : "");
      row.dataset.id = jobId;

      const cb = document.createElement("input");
      cb.type = "checkbox";
      cb.className = "jh-modal-cb";
      cb.checked = selectedIds.has(jobId);
      cb.addEventListener("change", () => toggleSelect(jobId, row, cb));

      const logoWrap = document.createElement("div");
      logoWrap.className = "jh-modal-logo";
      logoWrap.addEventListener("click", (e) => {
        e.preventDefault();
        toggleSelect(jobId, row, cb);
      });
      if (meta.logo) {
        const img = document.createElement("img");
        img.src = meta.logo;
        img.alt = "";
        img.loading = "lazy";
        logoWrap.appendChild(img);
      } else {
        logoWrap.classList.add("jh-modal-logo--placeholder");
        logoWrap.textContent = (meta.company || "?")[0].toUpperCase();
      }

      const info = document.createElement("a");
      info.className = "jh-modal-job-link";
      info.href = meta.url || `https://www.linkedin.com/jobs/view/${jobId}/`;
      info.target = "_blank";
      info.rel = "noopener";

      const jobTitle = document.createElement("span");
      jobTitle.className = "jh-modal-job-title";
      jobTitle.textContent = meta.title || "Unknown";

      const jobCompany = document.createElement("span");
      jobCompany.className = "jh-modal-job-company";
      jobCompany.textContent = meta.company || "Unknown";

      const details = [];
      if (meta.location) details.push(meta.location);
      if (meta.metadata) details.push(meta.metadata);
      const detailLine = document.createElement("span");
      detailLine.className = "jh-modal-job-detail";
      detailLine.textContent = details.join(" \u00b7 ");

      const timeLine = document.createElement("span");
      timeLine.className = "jh-modal-job-time";
      const parts = [];
      if (meta.postedAt) parts.push("Posted " + timeAgo(meta.postedAt));
      if (meta.appliedAt) parts.push("Applied " + timeAgo(meta.appliedAt));
      timeLine.textContent = parts.join(" \u00b7 ");

      info.appendChild(jobTitle);
      info.appendChild(jobCompany);

      const metaDiv = document.createElement("div");
      metaDiv.className = "jh-modal-job-meta";
      if (detailLine.textContent) metaDiv.appendChild(detailLine);
      if (timeLine.textContent) metaDiv.appendChild(timeLine);

      row.appendChild(cb);
      row.appendChild(logoWrap);
      row.appendChild(info);
      row.appendChild(metaDiv);
      list.appendChild(row);
    }

    const end = Math.min(start + perPage, filtered.length);
    pageInfo.textContent = `${start + 1}-${end} of ${filtered.length}`;
    prevBtn.disabled = currentPage <= 1;
    nextBtn.disabled = currentPage >= totalPages;

    updateToolbarState();
  }

  renderList();
  searchInput.focus();
}

// --- Init ---

let hideDebounceTimer = null;
const hideObserver = new MutationObserver(() => {
  if (!isContextValid()) { hideObserver.disconnect(); return; }
  if (hideDebounceTimer) return;
  hideDebounceTimer = setTimeout(() => {
    hideDebounceTimer = null;
    handlePageChange();
  }, 300);
});

function isJobsPage() {
  return /^\/jobs(\/|$)/.test(window.location.pathname);
}

function isJobDetailPage() {
  return /^\/jobs\/view\/\d+/.test(window.location.pathname);
}

function handlePageChange() {
  const onJobsPage = isJobsPage();
  const onDetailPage = isJobDetailPage();

  // Show/hide floating badge — only on /jobs/ pages
  const widget = document.getElementById("jh-hidden-widget");
  if (onJobsPage) {
    if (!widget) createFloatingBadge();
  } else {
    const bar = document.getElementById("jh-bottom-bar");
    if (bar) bar.remove();
    closeFilterPopup();
  }

  // Show/hide detail page elements — only on /jobs/view/ pages
  if (!onDetailPage) {
    const btnGroup = document.querySelector(".jh-detail-btn-group");
    if (btnGroup) btnGroup.remove();
    removeCenterOverlay();
    const blurred = document.querySelector(".jh-detail-blurred");
    if (blurred) blurred.classList.remove("jh-detail-blurred");
    detailPageState = null;
  }

  if (onJobsPage) processJobCards();
  updateStrategyIndicator();
}

// Sync in-memory state when another tab writes to storage
chrome.storage.onChanged.addListener((changes, area) => {
  if (area !== "local") return;
  if (changes.debugMode) {
    debugMode = !!changes.debugMode.newValue;
    updateStrategyIndicator();
  }
  if (changes[POSTER_STORAGE_KEY]) {
    hiddenPosters = changes[POSTER_STORAGE_KEY].newValue || {};
    processJobCards();
    updateBadge();
    if (detailPageState) updateDetailPageState();
  }
  if (changes[APPLIED_STORAGE_KEY]) {
    appliedJobs = changes[APPLIED_STORAGE_KEY].newValue || {};
    processJobCards();
    updateAppliedBadge();
    if (detailPageState) updateDetailPageState();
  }
  if (changes[STORAGE_KEY]) {
    hiddenJobs = changes[STORAGE_KEY].newValue || {};
    updateBadge();
    if (detailPageState) updateDetailPageState();
  }
  if (changes[FILTER_KEY]) {
    filterSettings = changes[FILTER_KEY].newValue || { countries: [], time: null };
    updateFilterBtnState();
    processJobCards();
  }
});

async function init() {
  await Promise.all([loadHiddenJobs(), loadHiddenPosters(), loadAppliedJobs(), loadFilterSettings(), loadDebugMode()]);
  handlePageChange();
  hideObserver.observe(document.body, { childList: true, subtree: true });
}

init();
