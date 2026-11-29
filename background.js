
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status === 'complete' && tab.url?.startsWith('https://sms.pampangastateu.edu.ph/')) {
        chrome.scripting.executeScript({
            target: { tabId: tabId },
            world: 'MAIN',
            func: gradeReader
        });
    }
});


function gradeReader() {
    if (window.__API_READER_LOADED__) return;
    window.__API_READER_LOADED__ = true;

    const cleanText = value => (value || '').replace(/\s+/g, ' ').trim();
    const yearFromText = value => {
        const match = cleanText(value).match(/20\d{2}\s*[-–]\s*20\d{2}/);
        return match ? match[0] : '';
    };
    const looksLikeYear = value => {
        const text = cleanText(value);
        return Boolean(yearFromText(text) ||
            /(?:1st|2nd|3rd|4th|first|second|third|fourth)\s+year/i.test(text) ||
            /(?:year|yr)\s*[1-4]\b/i.test(text));
    };
    const getYearLabel = (value, fallback = '') => yearFromText(value) ||
        (/(?:1st|2nd|3rd|4th|first|second|third|fourth)\s+year|(?:year|yr)\s*[1-4]\b/i.test(cleanText(value)) ? cleanText(value) : fallback);

    function parseGrades(response, requestUrl, explicitYear = '') {
        if (!response || !response.list) return [];

        const parser = new DOMParser();
        const doc = parser.parseFromString(response.list, 'text/html');
        const results = [];
        const getHeaderIndex = (headers, pattern) => headers.findIndex(header => pattern.test(header));
        const getNearbyYear = element => {
            let sibling = element.previousElementSibling;
            for (let index = 0; sibling && index < 4; index += 1) {
                if (looksLikeYear(sibling.innerText)) return cleanText(sibling.innerText);
                sibling = sibling.previousElementSibling;
            }
            return '';
        };
        const pageYearMatches = cleanText(doc.body.innerText).match(/20\d{2}\s*[-–]\s*20\d{2}/g) || [];
        const pageYears = [...new Set(pageYearMatches)];
        const pageYear = getYearLabel(explicitYear, '') || yearFromText(requestUrl) ||
            (pageYears.length === 1 ? pageYears[0] : '');

        doc.querySelectorAll('table').forEach(table => {
            const headerCells = Array.from(table.querySelectorAll('thead th, thead td'));
            const headers = headerCells.map(cell => cleanText(cell.innerText).toLowerCase());
            const yearIndex = getHeaderIndex(headers, /academic|school.*year|year.*level|^year$/i);
            const termIndex = getHeaderIndex(headers, /semester|term/i);
            const tableYear = getNearbyYear(table);
            let sectionYear = '';

            table.querySelectorAll('tr').forEach(row => {
                const allCells = Array.from(row.querySelectorAll('th, td'));
                const cols = Array.from(row.querySelectorAll('td'));
                if (!allCells.length) return;

                const rowText = cleanText(row.innerText);
                if (allCells.length === 1 && allCells[0].colSpan > 1) {
                    if (looksLikeYear(rowText)) sectionYear = rowText;
                    return;
                }
                if (!cols.length || cols.length < 7) return;

                const getCell = index => index >= 0 && cols[index] ? cleanText(cols[index].innerText) : '';
                const year = yearIndex >= 0 ? getCell(yearIndex) : (sectionYear || tableYear || pageYear);
                const term = termIndex >= 0 ? getCell(termIndex) : '';

                results.push({
                    Code: getCell(1),
                    Descriptive: getCell(2),
                    Units: getCell(3),
                    Grade: getCell(6),
                    Remarks: getCell(7),
                    Year: year,
                    Term: term
                });
            });
        });

        return results;
    }

    function dispatchGrades(results, year = '', isCurrent = true, semester = '') {
        if (!results.length) return;
        const taggedResults = results.map(item => ({
            ...item,
            Year: year || item.Year,
            Term: semester || item.Term
        }));
        window.dispatchEvent(new CustomEvent('GRADES_DATA_READY', {
            detail: JSON.stringify({ data: taggedResults, year, semester, isCurrent })
        }));
    }

    function getYearSelectors() {
        return Array.from(document.querySelectorAll('select')).map(select => {
            const options = Array.from(select.options).filter(option => looksLikeYear(option.textContent) || looksLikeYear(option.value));
            return { select, options, fieldName: select.name || select.id };
        }).filter(item => item.fieldName && item.options.length > 1);
    }

    function isSemesterOption(option) {
        const text = cleanText(`${option.textContent} ${option.value}`);
        return /semester|term|(?:1st|2nd|3rd|4th|first|second|third|fourth)\b/i.test(text);
    }

    function getSemesterSelectors() {
        return Array.from(document.querySelectorAll('select')).map(select => {
            const options = Array.from(select.options).filter(isSemesterOption);
            return { select, options, fieldName: select.name || select.id };
        }).filter(item => item.fieldName && item.options.length > 1);
    }

    function getSelectedYearLabel() {
        const selector = getYearSelectors()[0];
        return selector?.select.selectedOptions?.[0]?.textContent || '';
    }

    function getSelectedSemesterLabel() {
        const selector = getSemesterSelectors()[0];
        return selector?.select.selectedOptions?.[0]?.textContent || '';
    }

    const requests = new WeakMap();
    const rawOpen = window.XMLHttpRequest.prototype.open;

    window.XMLHttpRequest.prototype.open = function (method, url) {
        requests.set(this, {
            method: String(method || 'GET'),
            url: String(url || '')
        });
        this.addEventListener('load', () => {
            try {
                const request = requests.get(this);
                if (!request?.url.includes('/students/grades/event')) return;
                const response = JSON.parse(this.responseText);
                const results = parseGrades(response, request?.url || '');
                dispatchGrades(results, getSelectedYearLabel(), true, getSelectedSemesterLabel());
            } catch (e) { }
        });
        return rawOpen.apply(this, arguments);
    };
}

let saveGradesQueue = Promise.resolve();

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message.type === "RESET_GRADES") {
        saveGradesQueue = saveGradesQueue.then(() => new Promise(resolve => {
            chrome.storage.local.remove(["interceptedGrades", "allGrades"], resolve);
        }));
        return true;
    }

    if (message.action === "getGrades") {
        chrome.storage.local.get(["interceptedGrades", "allGrades"], (result) => {
            sendResponse({
                data: result.interceptedGrades || [],
                allData: result.allGrades || result.interceptedGrades || []
            });
        });
        return true;
    }

    if (message.type === "SAVE_GRADES") {
        const incoming = Array.isArray(message.data) ? message.data : [];
        const isCurrent = message.isCurrent !== false;
        saveGradesQueue = saveGradesQueue.then(() => new Promise(resolve => {
            chrome.storage.local.get(["interceptedGrades", "allGrades"], result => {
                const current = Array.isArray(result.interceptedGrades) ? result.interceptedGrades : [];
                const existing = Array.isArray(result.allGrades) ? result.allGrades : current;
                const merged = [];
                const seen = new Set();
                const getKey = item => [
                    item.Year || '',
                    item.Term || '',
                    item.Code || '',
                    item.Descriptive || '',
                    item.Units || '',
                    item.Grade || '',
                    item.Remarks || ''
                ].join('|');

                [...existing, ...incoming].forEach(item => {
                    const key = getKey(item);
                    if (seen.has(key)) return;
                    seen.add(key);
                    merged.push(item);
                });

                const nextStorage = {
                    interceptedGrades: isCurrent ? incoming : current,
                    allGrades: merged
                };
                chrome.storage.local.set(nextStorage, resolve);
            });
        }));
        return true;
    }
});


function checkAndClearData() {
    chrome.tabs.query({ url: "https://sms.pampangastateu.edu.ph/*" }, (tabs) => {
        if (tabs.length === 0) {
            chrome.storage.local.remove(["interceptedGrades", "allGrades"]);
        }
    });
}

chrome.tabs.onRemoved.addListener((tabId, removeInfo) => {
    checkAndClearData();
});

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    // Check if the user navigated away in the same tab
    if (changeInfo.status === 'complete' || changeInfo.url) {
        checkAndClearData();
    }
});


// ─── Auto-refresh when user navigates to the grades page ───
// Tracks per-tab: the URL that was already reloaded, so we never reload twice for the same navigation.
const reloadedGradesTabs = new Map(); // tabId -> reloadedUrl

function isGradesUrl(url) {
    return url &&
        url.toLowerCase().includes('grade') &&
        url.toLowerCase().startsWith('https://sms.pampangastateu.edu.ph/');
}

chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
    if (changeInfo.status !== 'complete' || !tab.url) return;

    if (isGradesUrl(tab.url)) {
        const alreadyReloadedUrl = reloadedGradesTabs.get(tabId);

        if (alreadyReloadedUrl === tab.url) {
            // This 'complete' event is from our own reload — do nothing
            return;
        }

        // First time arriving at this grades URL — mark and reload once
        reloadedGradesTabs.set(tabId, tab.url);
        chrome.tabs.reload(tabId);
    } else {
        // Navigated away from grades — clear the tracker so a future
        // navigation back to grades will trigger a fresh reload
        reloadedGradesTabs.delete(tabId);
    }
});

// Clean up when a tab is closed
chrome.tabs.onRemoved.addListener((tabId) => {
    reloadedGradesTabs.delete(tabId);
});
