if (location.pathname.includes('/students/grades')) {
    chrome.runtime.sendMessage({ type: "RESET_GRADES" });
}

window.addEventListener('GRADES_DATA_READY', (event) => {
    const payload = typeof event.detail === 'string' ? JSON.parse(event.detail) : event.detail;
    const results = Array.isArray(payload) ? payload : payload?.data || [];
    chrome.runtime.sendMessage({
        type: "SAVE_GRADES",
        data: results,
        isCurrent: Array.isArray(payload) ? true : payload?.isCurrent !== false
    });
});
