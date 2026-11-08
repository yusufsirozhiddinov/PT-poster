// background.js — FINAL FIXED VERSION
// === KEEP BACKGROUND ALIVE FOREVER — POPUP OPENS INSTANTLY ===
chrome.runtime.onInstalled.addListener(() => {
  chrome.alarms.create("keepAlive", { delayInMinutes: 0.5, periodInMinutes: 0.5 });
});

chrome.alarms.onAlarm.addListener((alarm) => {
  if (alarm.name === "keepAlive") {
    // Keep service worker awake
    console.log('%c[PT POSTER] Keep-alive ping', 'color: #0f0');
  }
});
const TARGET_HOST = 'relay.amazon.com';
const INJECT_FILE = 'inpage.js';

// Keep loads in chrome.storage.session (survives sleep, per-tab)
const loadMaps = {}; // in-memory cache
async function getLoadMap(tabId) {
  if (loadMaps[tabId]) return loadMaps[tabId];
  const result = await chrome.storage.session.get(tabId.toString());
  loadMaps[tabId] = result[tabId] || {};
  return loadMaps[tabId];
}
async function setLoadMap(tabId, map) {
  loadMaps[tabId] = map;
  await chrome.storage.session.set({ [tabId]: map });
}
async function clearLoadMap(tabId) {
  delete loadMaps[tabId];
  await chrome.storage.session.remove(tabId.toString());
}

function findLoadByPartialId(loadMap, partialId) {
  for (const fullId in loadMap) {
    if (fullId.includes(partialId)) {
      return loadMap[fullId];
    }
  }
  return null;
}

// === FULL STATE NAME MAPPING ===
const STATE_CODE_TO_NAME = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California",
  CO: "Colorado", CT: "Connecticut", DE: "Delaware", FL: "Florida", GA: "Georgia",
  HI: "Hawaii", ID: "Idaho", IL: "Illinois", IN: "Indiana", IA: "Iowa",
  KS: "Kansas", KY: "Kentucky", LA: "Louisiana", ME: "Maine", MD: "Maryland",
  MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi", MO: "Missouri",
  MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio",
  OK: "Oklahoma", OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina",
  SD: "South Dakota", TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont",
  VA: "Virginia", WA: "Washington", WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming"
};

let preferredStateCodes = new Set();
let preferredStateFullNames = new Set();

// Load saved preferred states & convert to full names
function updateStateSets(savedCodes) {
  preferredStateCodes = new Set(savedCodes || []);
  preferredStateFullNames = new Set(
    (savedCodes || []).map(code => STATE_CODE_TO_NAME[code] || code)
  );
}

// Initial load
chrome.storage.sync.get({ selectedStates: [] }, (res) => {
  updateStateSets(res.selectedStates);
});

// Sync updates from popup dropdown
chrome.storage.onChanged.addListener((changes, namespace) => {
  if (namespace === "sync" && changes.selectedStates) {
    updateStateSets(changes.selectedStates.newValue);
    console.log('[PT POSTER] Filter Updated -> Codes:', Array.from(preferredStateCodes), '| Full Names:', Array.from(preferredStateFullNames));
  }
});

// Helper: Match either Code or Full Name for origin/destination/stops
function isLoadMatchingStates(load) {
  if (preferredStateCodes.size === 0) return false;

  const pickupState = load.startLocation?.state;
  const deliveryState = load.endLocation?.state;

  // Resolve full names for raw API states if available
  const pickupFullName = STATE_CODE_TO_NAME[pickupState] || pickupState;
  const deliveryFullName = STATE_CODE_TO_NAME[deliveryState] || deliveryState;

  // Check origin & destination against both codes and full names
  if (pickupState && (preferredStateCodes.has(pickupState) || preferredStateFullNames.has(pickupFullName))) return true;
  if (deliveryState && (preferredStateCodes.has(deliveryState) || preferredStateFullNames.has(deliveryFullName))) return true;

  // Check intermediate stops if present
  if (Array.isArray(load.loads)) {
    for (const leg of load.loads) {
      const legStart = leg.startLocation?.state;
      const legEnd = leg.endLocation?.state;
      const legStartFull = STATE_CODE_TO_NAME[legStart] || legStart;
      const legEndFull = STATE_CODE_TO_NAME[legEnd] || legEnd;

      if (legStart && (preferredStateCodes.has(legStart) || preferredStateFullNames.has(legStartFull))) return true;
      if (legEnd && (preferredStateCodes.has(legEnd) || preferredStateFullNames.has(legEndFull))) return true;
    }
  }

  return false;
}

const matchedStateLoadIds = {}; // { tabId: Set<loadId> }

async function setMatchedLoadIds(tabId, loadIdSet) {
  const arr = Array.from(loadIdSet);
  matchedStateLoadIds[tabId] = loadIdSet;
  await chrome.storage.session.set({ [`matched_ids_${tabId}`]: arr });
}

async function getMatchedLoadIds(tabId) {
  if (matchedStateLoadIds[tabId]) return matchedStateLoadIds[tabId];
  const res = await chrome.storage.session.get(`matched_ids_${tabId}`);
  const arr = res[`matched_ids_${tabId}`] || [];
  matchedStateLoadIds[tabId] = new Set(arr);
  return matchedStateLoadIds[tabId];
}

function extractLoadInfo(load) {
  if (!load) return null;
  const stops = Array.isArray(load.loads) ? load.loads.length + 1 : load.stopCount || 1;
  const payoutRaw = load.payout?.value || 0;
  const milesRaw = load.totalDistance?.value || 1;
  const ratePerMile = Math.floor((payoutRaw / milesRaw) * 100) / 100;

  return {
    pickupCity: load.startLocation?.city || null,
    pickupState: load.startLocation?.state || null,
    pickupLatitude: load.startLocation?.latitude || null,
    pickupLongitude: load.startLocation?.longitude || null,
    pickupTime: load.firstPickupTime || null,
    deliveryCity: load.endLocation?.city || null,
    deliveryState: load.endLocation?.state || null,
    deliveryLatitude: load.endLocation?.latitude || null,
    deliveryLongitude: load.endLocation?.longitude || null,
    deliveryTime: load.lastDeliveryTime || null,
    payout: Math.trunc(payoutRaw),
    stops: stops,
    miles: Math.trunc(milesRaw),
    ratePerMile: ratePerMile,
    driverType: load.transitOperatorType === "TEAM_DRIVER" ? "TEAM" : "SOLO"
  };
}

// COPY_LOAD_ID handler
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === "COPY_LOAD_ID") {
    (async () => {
      const tabId = sender.tab?.id;
      if (!tabId || !msg.loadId) {
        sendResponse({ success: false, error: "Invalid request" });
        return;
      }

      const loadMap = await getLoadMap(tabId);
      const matchedLoad = findLoadByPartialId(loadMap, msg.loadId);

      if (!matchedLoad) {
        sendResponse({ success: false, error: "Load not found (maybe old search)" });
        return;
      }

      const loadInfo = extractLoadInfo(matchedLoad);
      const jsonToCopy = JSON.stringify(loadInfo, null, 2);

      chrome.tabs.sendMessage(tabId, { action: "COPY_TO_CLIPBOARD", data: jsonToCopy }, () => {
        if (chrome.runtime.lastError) {
          console.warn("Content script unreachable:", chrome.runtime.lastError.message);
        }
        sendResponse({ success: true, data: loadInfo });
      });
    })();
    return true; // async response
  }

  if (msg.type === "GET_MATCHED_STATE_LOADS") {
    const tabId = sender.tab?.id || msg.tabId;
    if (!tabId) {
      sendResponse({ success: false, matchedLoadIds: [] });
      return false;
    }

    getMatchedLoadIds(tabId).then((set) => {
      sendResponse({ success: true, matchedLoadIds: Array.from(set) });
    });
    return true;
  }
});

// Capture API responses, match loads, & LOG MATCHED LOADS TO CONSOLE
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg.type !== 'relay-capture') return;
  const payload = msg.payload;
  const tabId = sender.tab?.id;
  if (!tabId || payload.type !== 'request-end') return;

  const opportunities = payload.responseBody?.workOpportunities || {};

  (async () => {
    const map = await getLoadMap(tabId);
    const matchingIds = new Set();
    const matchedLoadsList = [];

    for (const key in opportunities) {
      const load = opportunities[key];
      if (load.id) {
        map[load.id] = load;

        if (isLoadMatchingStates(load)) {
          matchingIds.add(load.id);
          matchedLoadsList.push({
            id: load.id,
            origin: `${load.startLocation?.city}, ${load.startLocation?.state} (${STATE_CODE_TO_NAME[load.startLocation?.state] || ''})`,
            destination: `${load.endLocation?.city}, ${load.endLocation?.state} (${STATE_CODE_TO_NAME[load.endLocation?.state] || ''})`,
            payout: load.payout?.value,
            rawLoadObj: load
          });
        }
      }
    }

    await setLoadMap(tabId, map);
    await setMatchedLoadIds(tabId, matchingIds);

    // === LOG TO EXTENSION CONSOLE ===
    if (matchedLoadsList.length > 0) {
      console.group(`%c[PT POSTER] Found ${matchedLoadsList.length} Loads Matching Preferred Full State Names`, 'color: #27ae60; font-weight: bold; font-size: 13px;');
      console.log('Active Preferred States Filter:', Array.from(preferredStateFullNames));
      console.table(matchedLoadsList.map(l => ({ ID: l.id, Origin: l.origin, Destination: l.destination, Payout: `$${l.payout}` })));
      console.log('Full Raw Matched Objects:', matchedLoadsList);
      console.groupEnd();
    } else {
      console.log(`[PT POSTER] Search response evaluated (${Object.keys(opportunities).length} loads). 0 matched active state filters.`);
    }

    // Send matching IDs to content script for DOM removal
    chrome.tabs.sendMessage(tabId, {
      type: "STATE_MATCHING_LOADS_UPDATED",
      matchedLoadIds: Array.from(matchingIds)
    }).catch(() => {});
  })();
});

// === INJECTION CONTROL ===
const injectedTabs = new Set();

const tryInject = async (tabId) => {
  if (injectedTabs.has(tabId)) {
    console.log('[PT POSTER] Already injected → tab', tabId);
    return;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId, allFrames: false },
      files: ['inpage.js'],
      world: 'MAIN'
    });
    injectedTabs.add(tabId);
    console.log('[PT POSTER] inpage.js injected → tab', tabId);
  } catch (err) {
    console.warn('[PT POSTER] Injection failed:', err.message);
  }
};

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if (changeInfo.status === 'complete' && tab.url?.includes('relay.amazon.com')) {
    tryInject(tabId);
  }
});

chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (msg.type === 'inject-request' && sender.tab?.id) {
    tryInject(sender.tab.id);
    sendResponse({ ok: true });
    return true;
  }
});

if (chrome.webNavigation) {
  chrome.webNavigation.onCommitted.addListener((details) => {
    if (details.frameId === 0 && details.url.includes('relay.amazon.com')) {
      injectedTabs.delete(details.tabId);
      console.log('[PT POSTER] SPA navigation detected → allowing re-injection for tab', details.tabId);
    }
  });
}

chrome.tabs.onRemoved.addListener((tabId) => {
  injectedTabs.delete(tabId);
  clearLoadMap(tabId);
});

console.log('[relay-monitor] background ready');