// =============================================
// PT POSTER — content.js — FINAL VERSION
// =============================================
// Features:
// • Dual Copy Button Mode (Popup + Card)
// • Perfect Load ID detection (inner div[id])
// • Instant Zero-Flash Preferred State Load Removal
// • Live DOM Monitoring & Queue Cleanup
// =============================================
window.__ALLOW_FUTURE_LOAD_ONCE__ = false;
let pendingRemovalIds = new Set();

// === PREVENT CRASHES WHEN EXTENSION RELOADS ===
chrome.runtime.onConnect.addListener(() => { });
chrome.runtime.onMessage.addListener(() => true); // keep port alive

// === 1. SILENCE AMAZON'S GARBAGE FONT ERRORS ===
(() => {
  const origError = console.error;
  console.error = (...args) => {
    if (typeof args[0] === 'string' && (
      args[0].includes('OTS parsing error') ||
      args[0].includes('Failed to decode downloaded font') ||
      args[0].includes('invalid sfntVersion')
    )) {
      return;
    }
    origError.apply(console, args);
  };
})();

// === 3. REMOVE MATCHED STATE LOADS FROM DOM ===
function removeMatchedStateLoadCards() {
  if (!window.location.href.includes("relay.amazon.com/loadboard/search")) return;

  const loadList = document.querySelector(".load-list");
  if (!loadList || pendingRemovalIds.size === 0) return;

  const cards = loadList.querySelectorAll(".load-card, .load-card__selected");
  cards.forEach(card => {
    const idDiv = card.querySelector("div[id]");
    if (!idDiv?.id) return;

    const domLoadId = idDiv.id;
    const matchedId = Array.from(pendingRemovalIds).find(id => 
      id.includes(domLoadId) || domLoadId.includes(id)
    );

    if (matchedId) {
      console.log(`[PT POSTER] Removed matched state card: ${domLoadId}`);
      card.remove();
      pendingRemovalIds.delete(matchedId);
    }
  });
}



// === 2. STYLESHEET FOR INSTANT ZERO-FLASH HIDING ===
const hideStyle = document.createElement("style");
hideStyle.id = "pt-instant-hide-style";
(document.head || document.documentElement).appendChild(hideStyle);

function clearPreHideStyle() {
  const preStyle = document.getElementById("pt-pre-hide-style");
  if (preStyle) {
    preStyle.textContent = "";
  }
}

// Handle updates from background script for preferred states matching loads
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "STATE_MATCHING_LOADS_UPDATED") {
    const matchedIds = msg.matchedLoadIds || [];

    if (matchedIds.length > 0) {
      // Create explicit hide rules for matched IDs
      const selectors = matchedIds.map(id => `div[id*="${id}"]`).join(",\n");
      hideStyle.textContent = `
        ${selectors} {
          display: none !important;
          visibility: hidden !important;
          height: 0 !important;
          margin: 0 !important;
          padding: 0 !important;
          overflow: hidden !important;
        }
      `;
    } else {
      hideStyle.textContent = "";
    }

    // Only un-hide the general container once specific load IDs are hidden
    requestAnimationFrame(() => {
      clearPreHideStyle();
    });

    pendingRemovalIds = new Set(matchedIds);
    removeMatchedStateLoadCards();
  }
});

// Fetch initial matched load IDs from background on script load
chrome.runtime.sendMessage({ type: "GET_MATCHED_STATE_LOADS" }, (response) => {
  if (response?.success) {
    pendingRemovalIds = new Set(response.matchedLoadIds);
    removeMatchedStateLoadCards();
  }
});

// === 4. SAFE STORAGE GET ===
async function getSetting(key, defaultValue) {
  return new Promise((resolve) => {
    try {
      chrome.storage.sync.get({ [key]: defaultValue }, (result) => {
        if (chrome.runtime.lastError) {
          resolve(defaultValue);
        } else {
          resolve(result[key]);
        }
      });
    } catch {
      resolve(defaultValue);
    }
  });
}

getSetting("blockFutureLoads", true).then(value => {
  window.FUTURE_LOAD_BLOCKING_ENABLED = value;
  console.log("%c[PT POSTER] Future Load Blocking (loaded): " + value, "color:#e67e22;font-weight:bold");
  runDateBlocking();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "FUTURE_BLOCK_TOGGLE") {
    window.FUTURE_LOAD_BLOCKING_ENABLED = message.enabled;
    console.log('%c[PT POSTER] Future Load Blocking →', 'color: #e74c3c; font-weight: bold', message.enabled ? 'ON' : 'OFF');
    runDateBlocking();
    return true;
  }
  return false;
});

// === 5. CREATE UNIQUE BUTTON ===
function createFreshCopyButton() {
  const btn = document.createElement("button");
  btn.textContent = "Copy";
  btn.classList.add("my-copy-btn");
  Object.assign(btn.style, {
    height: "38px",
    fontSize: "13.5px",
    fontWeight: "700",
    borderRadius: "10px",
    background: "#09FF74",
    color: "black",
    border: "none",
    cursor: "pointer",
    boxShadow: "0 3px 8px rgba(9,255,116,0.3)",
    transition: "all 0.2s",
    fontFamily: "inherit",
    zIndex: "10"
  });

  if (!document.getElementById("my-copy-btn-style")) {
    const style = document.createElement('style');
    style.id = "my-copy-btn-style";
    style.textContent = `
    .css-1jxh1bg > :nth-child(2) { width: calc(32.41%) !important; }
    .css-1jxh1bg > :nth-child(3) { width: calc(8.33%) !important; }
    .css-1jxh1bg > :nth-child(5) { width: calc(11.11%) !important; }
    .css-1jxh1bg > :nth-child(6) { width: calc(9.26%) !important; }
    .css-1jxh1bg > :nth-child(7) { width: calc(13.89%) !important; }
    .css-1jxh1bg > .my-copy-btn { width: calc(6%) !important; }
    `;
    document.head.appendChild(style);
  }

  return btn;
}

(function () {
    let notificationObserver = null;

    function checkNotifications(parent) {
        const notifications = parent.querySelectorAll(".optimus-banner-alert-footer");
        notifications.forEach(notification => {
            const text = notification.innerText.trim();
            if (text.includes("Click here to view/book.")) {
                notification.remove();
            }
        });
    }

    function startNotificationMonitor(parent) {
        checkNotifications(parent);
        if (notificationObserver) notificationObserver.disconnect();
        notificationObserver = new MutationObserver(() => checkNotifications(parent));
        notificationObserver.observe(parent, { childList: true, subtree: true });
    }

    const existingParent = document.getElementById("carrier-central-notification");
    if (existingParent) {
        startNotificationMonitor(existingParent);
        return;
    }

    const pageObserver = new MutationObserver(() => {
        const parent = document.getElementById("carrier-central-notification");
        if (parent) {
            pageObserver.disconnect();
            startNotificationMonitor(parent);
        }
    });

    pageObserver.observe(document.body, { childList: true, subtree: true });
})();

// === 6. DATE BLOCKING (FUTURE LOADS) ===
function checkAndDisable(timeString) {
  const btn = document.getElementById("rlb-book-btn");
  if (!btn) return;

  const shouldBlock = window.FUTURE_LOAD_BLOCKING_ENABLED !== false;
  if (window.__ALLOW_FUTURE_LOAD_ONCE__ === true) return;

  const timeInfo = getPickupTimeInfo(timeString);

  if (!timeInfo.within12Hours && shouldBlock) {
    btn.disabled = true;
    btn.style.backgroundColor = "gray";
    btn.style.color = "white";
    btn.style.cursor = "not-allowed";
    btn.style.opacity = "0.6";
    btn.textContent = "⚠️ BOOK";
    injectFutureLoadCheckbox(timeString);
  } else {
    btn.disabled = false;
    btn.style.backgroundColor = "";
    btn.style.color = "";
    btn.style.cursor = "";
    btn.style.opacity = "";
    btn.textContent = "Book";
  }
}

function injectPickupCountdown(dateSpan, timeInfo) {
    if (!dateSpan || !timeInfo) return;
    dateSpan.parentElement?.querySelector(".pt-pu-countdown")?.remove();
    if (!timeInfo.within12Hours) return;

    const countdown = document.createElement("span");
    countdown.className = "pt-pu-countdown";
    countdown.textContent = `${timeInfo.hours}h ${timeInfo.minutes}m`;
    countdown.style.marginLeft = "18px";
    countdown.style.color = "#d32f2f";
    countdown.style.fontSize = "16px";
    countdown.style.fontWeight = "700";
    countdown.style.whiteSpace = "nowrap";

    dateSpan.insertAdjacentElement("afterend", countdown);
}

function injectFutureLoadCheckbox(timeString) {
  const btn = document.getElementById("rlb-book-btn");
  if (!btn || !btn.disabled) return;

  const container = document.querySelector(".css-8ubre6");
  if (!container || document.getElementById("future-load-checkbox")) return;

  const label = document.createElement("label");
  label.style.display = "flex";
  label.style.alignItems = "center";
  label.style.gap = "10px";
  label.style.fontSize = "18px";
  label.style.fontWeight = "600";
  label.style.marginTop = "12px";
  label.style.cursor = "pointer";

  const checkbox = document.createElement("input");
  checkbox.type = "checkbox";
  checkbox.id = "future-load-checkbox";
  checkbox.style.width = "22px";
  checkbox.style.height = "22px";
  checkbox.style.cursor = "pointer";

  const text = document.createTextNode("BOOK FUTURE LOAD");
  label.appendChild(checkbox);
  label.appendChild(text);
  container.appendChild(label);

  checkbox.addEventListener("change", () => {
    if (checkbox.checked) {
      window.__ALLOW_FUTURE_LOAD_ONCE__ = true;
      btn.disabled = false;
      btn.style.backgroundColor = "";
      btn.style.color = "";
      btn.style.cursor = "";
      btn.style.opacity = "";
      btn.textContent = "Book";
    } else {
      window.__ALLOW_FUTURE_LOAD_ONCE__ = false;
      checkAndDisable(timeString);
    }
  });
}

function runDateBlocking() {
  document.querySelectorAll(".css-5e70kp").forEach(block => {
    try {
      const outerDiv = block.querySelector(":scope > div:nth-child(2)");
      const dateP = outerDiv?.querySelector(":scope > p.css-1maqsxd.css-1gmvhuf");
      const innerDiv = dateP?.querySelector(":scope > div.css-163ns6o");
      const dateSpan = innerDiv?.querySelector(":scope > span.wo-card-header__components");
      if (!dateSpan) return;

      const dateText = dateSpan.textContent.trim();
      const timeInfo = getPickupTimeInfo(dateText);
      injectPickupCountdown(dateSpan, timeInfo);
      checkAndDisable(dateText);
    } catch (err) {
      console.error("Error processing block:", err);
    }
  });
}

// === 7. MAIN ATTACH LISTENER ===
let firstEntity = null;

async function attachListener() {
  if (pendingRemovalIds.size > 0) {
    removeMatchedStateLoadCards();
  }

  const mode = await getSetting("copyButtonMode", "popup");

  if (mode === "card") {
    const loadList = document.querySelector(".load-list");
    if (!loadList) return;

    const cards = loadList.querySelectorAll(".load-card, .load-card__selected");
    runDateBlocking();
    cards.forEach(card => {
      if (card.querySelector(".my-copy-btn")) return;

      const idDiv = card.querySelector("div[id]");
      if (!idDiv?.id || idDiv.id.length < 10) return;

      const milesRow = card.querySelector(".css-8a5j1c");
      const driverRow = card.querySelector(".css-3kf4i7");
      if (!milesRow || !driverRow) return;

      const btn = createFreshCopyButton();
      milesRow.parentNode.insertBefore(btn, driverRow);

      btn.addEventListener("click", async (e) => {
        e.stopPropagation();
        e.preventDefault();

        btn.textContent = "Copying...";
        btn.style.background = "#00aaff";

        await new Promise(r => setTimeout(r, 80));

        const currentIdDiv = card.querySelector("div[id]");
        if (!currentIdDiv?.id) {
          btn.textContent = "No ID";
          btn.style.background = "#ff4444";
          setTimeout(() => {
            btn.textContent = "Copy";
            btn.style.background = "#09FF74";
          }, 1500);
          return;
        }

        const loadId = currentIdDiv.id;
        try {
          const resp = await chrome.runtime.sendMessage({
            type: "COPY_LOAD_ID",
            loadId: loadId
          });

          if (resp?.success) {
            btn.textContent = "Copied!";
            btn.style.background = "#00D15E";
            setTimeout(() => {
              btn.textContent = "Copy";
              btn.style.background = "#09FF74";
            }, 1200);
          } else {
            btn.textContent = "Not Found";
            btn.style.background = "#ff4444";
            setTimeout(() => {
              btn.textContent = "Copy";
              btn.style.background = "#09FF74";
            }, 1500);
          }
        } catch (err) {
          btn.textContent = "Error";
          btn.style.background = "#ff0000";
          setTimeout(() => {
            btn.textContent = "Copy";
            btn.style.background = "#09FF74";
          }, 1500);
        }
      });
    });

    return;
  }

  const entities = Array.from(document.querySelectorAll(".entity-id"))
    .filter(el => el && el.offsetParent !== null);

  if (entities.length === 0) return;
  if (firstEntity === entities[0]) return;
  firstEntity = entities[0];

  const targetDiv = [...document.querySelectorAll("div.css-1q48g4q")]
    .find(div => div && div.querySelector("p.css-1nws0dp"));

  if (targetDiv && !targetDiv.querySelector(".my-copy-btn")) {
    const btn = createFreshCopyButton();
    btn.style.width = "110px";
    btn.style.height = "40px";
    const ref = targetDiv.querySelector("p.css-1nws0dp");
    if (ref) {
      targetDiv.insertBefore(btn, ref);
    } else {
      targetDiv.appendChild(btn);
    }

    btn.addEventListener("click", async () => {
      const loadId = getInfo();
      if (!loadId) return;

      btn.textContent = "Copying...";
      try {
        const resp = await chrome.runtime.sendMessage({
          type: "COPY_LOAD_ID",
          loadId: loadId
        });
        if (resp?.success) {
          btn.textContent = "Copied!";
          btn.style.background = "#00D15E";
          setTimeout(() => {
            btn.textContent = "Copy";
            btn.style.background = "#09FF74";
          }, 1500);
        }
      } catch (err) {
        btn.textContent = "Error";
        btn.style.background = "#ff0000";
      }
    });
  }

  runDateBlocking();
}

// === 8. OBSERVER ===
const observer = new MutationObserver(attachListener);
observer.observe(document.body, { childList: true, subtree: true });
attachListener();

// === 9. FORWARD MESSAGES FROM INPAGE ===
window.addEventListener('message', (event) => {
  if (event.data?.__RELAY_MONITOR__) {
    try {
      if (chrome.runtime?.id) {
        chrome.runtime.sendMessage({
          type: 'relay-capture',
          payload: event.data
        });
      }
    } catch (err) {}
  }
});

try {
  chrome.runtime.sendMessage({ type: 'inject-request' });
} catch (e) { }

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.action === "COPY_TO_CLIPBOARD") {
    navigator.clipboard.writeText(message.data).then(() => {
      sendResponse({ success: true });
    }).catch(() => {
      sendResponse({ success: false });
    });
    return true;
  }
  return false;
});

function getInfo() {
  const entityDivs = document.querySelectorAll(".entity-id");
  const p = entityDivs[0]?.querySelector("p");
  if (!p) return null;
  const text = p.textContent.trim();
  const parts = text.split("...");
  return parts.length > 1 ? parts[1] : null;
}

// === 10. TIMEZONE LOGIC ===
function getPickupTimeInfo(timeStr) {
  try {
    const m = timeStr.match(
      /^(\w{3})\s+(\w{3})\s+(\d{1,2})\s+(\d{2}):(\d{2})\s+(\w{3,4})$/
    );
    if (!m) throw new Error('Invalid format');

    const [, dow, monAbbr, dayStr, hourStr, minStr, tz] = m;
    const day   = Number(dayStr);
    const hour  = Number(hourStr);
    const minute = Number(minStr);

    const zoneMap = {
      CST: 'America/Chicago', CDT: 'America/Chicago',
      MST: 'America/Denver',  MDT: 'America/Denver',
      PST: 'America/Los_Angeles', PDT: 'America/Los_Angeles',
      EST: 'America/New_York', EDT: 'America/New_York',
    };
    const iana = zoneMap[tz];
    if (!iana) throw new Error(`Unsupported timezone: ${tz}`);

    const now = new Date();
    let year = now.getFullYear();

    const monthNames = ['Jan','Feb','Mar','Apr','May','Jun','Jul','Aug','Sep','Oct','Nov','Dec'];
    const month = monthNames.indexOf(monAbbr);
    if (month === -1) throw new Error(`Invalid month: ${monAbbr}`);

    let targetLocal = new Date(year, month, day, hour, minute, 0);

    if (targetLocal.getTime() < now.getTime() - (12 * 60 * 60 * 1000)) {
      year += 1;
      targetLocal = new Date(year, month, day, hour, minute, 0);
    }

    const targetUTC = targetLocal.getTime() -
                      targetLocal.getTimezoneOffset() * 60_000 +
                      getTargetOffsetMs(targetLocal, iana);

    const nowUTC = Date.now();
    const diffMs = targetUTC - nowUTC;

    const totalMinutes = Math.max(0, Math.floor(diffMs / 60000));
    const hours = Math.floor(totalMinutes / 60);
    const minutes = totalMinutes % 60;

    return {
      within12Hours: diffMs <= 12 * 60 * 60 * 1000,
      hours,
      minutes,
      diffMs
    };
  } catch (e) {
    return false;
  }
}

function getTargetOffsetMs(localDate, ianaZone) {
  const fmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: ianaZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });

  const parts = fmt.formatToParts(localDate);
  const obj = parts.reduce((acc, p) => (acc[p.type] = p.value, acc), {});

  const utc = Date.UTC(
    +obj.year,
    +obj.month - 1,
    +obj.day,
    +obj.hour,
    +obj.minute,
    +obj.second || 0
  );

  return localDate.getTime() - utc;
}

console.log('%c[PT POSTER] DOMINATION COMPLETE', 'color: #0f0; font-weight: bold; font-size: 16px;');